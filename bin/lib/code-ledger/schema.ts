/**
 * The shapes of the code ledger (`dev/code-ledger/`): what a person writes
 * (slices, features), what a survey worker writes (rows) and what the collector
 * measures (facts). Vocabulary: plan:code-ledger, Ontology.
 */
import { z } from "zod";

export const CATEGORIES = [
  "duplicate",
  "dead",
  "guard",
  "hedge",
  "verbose",
  "settled",
  "relevance",
] as const;

/** Whether these go is the boxholder's call, so a worker may only ask. */
const ASK_ONLY: ReadonlySet<string> = new Set(["hedge", "settled", "relevance"]);

const evidenceSchema = z.union([
  z.strictObject({ at: z.string().regex(/^.+:\d+$/, "write path:line"), quote: z.string().min(4) }),
  z.strictObject({
    search: z.string().min(3),
    in: z.array(z.string()).min(1),
    hits: z.array(z.string()),
  }),
]);

const findingFields = {
  into: z.string().optional(),
  saves: z.number().int().nonnegative().optional(),
  category: z.enum(CATEGORIES).optional(),
  why: z.string().min(10).optional(),
  evidence: z.array(evidenceSchema).optional(),
};

interface Finding {
  verdict: string;
  into?: string | undefined;
  saves?: number | undefined;
  category?: string | undefined;
  why?: string | undefined;
  evidence?: unknown[] | undefined;
}

/** What a verdict other than `keep` must carry. */
function findingProblems(finding: Finding): string[] {
  const { verdict, category } = finding;
  if (verdict === "keep") return category === undefined ? [] : ["a keep has no category"];
  const problems: string[] = [];
  if (category === undefined) problems.push(`${verdict} needs a category`);
  if (finding.why === undefined) problems.push(`${verdict} needs why`);
  if ((finding.evidence ?? []).length === 0) problems.push(`${verdict} needs evidence`);
  if (category !== undefined && ASK_ONLY.has(category) && verdict !== "ask") {
    problems.push(`category ${category} must have verdict ask`);
  }
  if (verdict === "merge" && finding.into === undefined) problems.push("merge needs into");
  if (verdict === "merge" && finding.saves === undefined) problems.push("merge needs saves");
  return problems;
}

function refineFinding(finding: Finding, ctx: z.RefinementCtx): void {
  for (const message of findingProblems(finding)) ctx.addIssue({ code: "custom", message });
}

const cutSchema = z
  .strictObject({
    lines: z.tuple([z.number().int().positive(), z.number().int().positive()]),
    verdict: z.enum(["merge", "delete", "ask"]),
    ...findingFields,
  })
  .superRefine(refineFinding);

export const rowSchema = z
  .strictObject({
    path: z.string(),
    does: z.string().min(15).max(400),
    features: z.array(z.string()),
    verdict: z.enum(["keep", "merge", "delete", "ask"]),
    ...findingFields,
    callers: z.array(z.string()).optional(),
    unsure: z.string().optional(),
    cuts: z.array(cutSchema).optional(),
  })
  .superRefine(refineFinding);

export const slicesSchema = z.strictObject({
  commit: z.string(),
  root: z.string(),
  slices: z.array(
    z.strictObject({
      id: z.string(),
      title: z.string(),
      include: z.array(z.string()).min(1),
      exclude: z.array(z.string()).optional(),
    }),
  ),
  excluded: z.array(z.strictObject({ reason: z.string(), pattern: z.string() })),
});

export const featuresSchema = z.array(
  z.strictObject({
    id: z.string().regex(/^[\da-z-]+$/),
    name: z.string(),
    kind: z.enum(["person", "agent", "developer", "platform"]),
    does: z.string(),
    surfaces: z.array(z.string()),
    question: z.string().optional(),
  }),
);

/** One question for the boxholder, priced from the rows it selects. */
export const decisionsSchema = z.array(
  z.strictObject({
    id: z.string().regex(/^[\da-z-]+$/),
    title: z.string(),
    question: z.string(),
    evidence: z.string(),
    /** What must move or be settled first, because something kept needs it. */
    before: z.string().optional(),
    /** Features removed whole. */
    features: z.array(z.string()).optional(),
    /** Path prefixes whose `ask` rows and cuts belong here. */
    paths: z.array(z.string()).optional(),
    /** Files that go whatever their row says. */
    include: z.array(z.string()).optional(),
    /** Path prefixes that stay: a kept feature needs them. */
    exclude: z.array(z.string()).optional(),
    /** Narrows `paths` to findings whose `why` holds one of these, case ignored. */
    whyHas: z.array(z.string()).optional(),
  }),
);

/** One job that several slices do. */
export const overlapSchema = z.strictObject({
  job: z.string(),
  where: z.array(z.string()).min(2),
  differs: z.string(),
  survivor: z.string(),
  saves: z.number().int(),
});

export type Decision = z.infer<typeof decisionsSchema>[number];
export type Overlap = z.infer<typeof overlapSchema>;
export type Evidence = z.infer<typeof evidenceSchema>;
export type Cut = z.infer<typeof cutSchema>;
export type Row = z.infer<typeof rowSchema>;
export type Slices = z.infer<typeof slicesSchema>;
export type Feature = z.infer<typeof featuresSchema>[number];

const reachSchema = z.enum(["app", "cli", "deploy", "dev", "test"]);

const fileFactsSchema = z.strictObject({
  path: z.string(),
  slice: z.string(),
  /** Non-blank lines, the measure `bin/project-size.ts` uses. */
  lines: z.number(),
  /** Files that import this one, tests left out. */
  importers: z.array(z.string()),
  testImporters: z.number(),
  /** Non-import references: files whose code or config names this path. */
  namedBy: z.array(z.string()),
  /** Entry-point kinds that reach the file. Empty is a lead, not proof. */
  reach: z.array(reachSchema),
  /** Exports no file outside the tests imports; `inFile` when the file itself uses it. */
  testOnlyExports: z.array(z.strictObject({ name: z.string(), line: z.number(), inFile: z.boolean() })),
  created: z.string(),
  lastChange: z.string(),
  commits: z.number(),
});

/** `imports` holds the product files the test imports directly. */
const testFactsSchema = z.strictObject({ path: z.string(), lines: z.number(), imports: z.array(z.string()) });

export const factsSchema = z.strictObject({
  commit: z.string(),
  commitDate: z.string(),
  excluded: z.array(z.strictObject({ reason: z.string(), files: z.number(), lines: z.number() })),
  files: z.array(fileFactsSchema),
  tests: z.array(testFactsSchema),
});

export type Reach = z.infer<typeof reachSchema>;
export type FileFacts = z.infer<typeof fileFactsSchema>;
export type TestFacts = z.infer<typeof testFactsSchema>;
export type Facts = z.infer<typeof factsSchema>;
