/**
 * Landmark card schema — a hand-curated bookmark for a directory.
 *
 * One landmark per directory; the file lives inside the directory it
 * describes (e.g. `_content/recipes/Recipes.landmark.card`). Its YAML
 * frontmatter carries one or more *roles*; an optional markdown body is the
 * place summary, shown first on the place page:
 *
 *   ---
 *   symbol:                          # the card's mark
 *     glyph: 🍳
 *   navigation:                      # human-facing surface
 *     label: Recipes
 *     links:
 *       - { ref: /_content/recipes/Bread.recipe.card, label: the bread }
 *     expand:
 *       - { query: "*.recipe.card", order: modified-desc }
 *   destinations:                    # filing targets
 *     - for: [triage]
 *       rules: "Recipes — anything describing how to cook a dish."
 *       procedure:
 *         ref: /_config/procedures/archive-recipe.procedure.card
 *   ---
 *   Bread is the weekly bake; the soup recipes are untested.
 *
 * At least one role should be present; a landmark with neither is inert.
 * See docs/landmarks.md and docs/triage.md.
 */

import { body, splitCardContent, cardSchema, renderFrontmatterBlock, type CardSchema } from "../exports/cards.js";
import { parseYaml } from "../lib/read-yaml.js";
import { z } from "zod";
import { CardSymbol } from "../shared/card-symbol.js";
import { Prominence } from "../shared/prominence.js";
import { SystemThemeChoiceSchema } from "../shared/card-theme/core.js";

/** Sort order for `expand` fan-out results. */
const LandmarkOrder = z.enum(["alphabetical", "modified-desc", "modified-asc"]);
export type LandmarkOrderType = z.infer<typeof LandmarkOrder>;

/**
 * A pinned reference to another card. `ref` is a box path with a leading `/`
 * (a path relative to the landmark's directory still resolves), validated
 * like any other ref. `label` is an optional display label (falls back to
 * the target's filename title).
 */
const LandmarkLink = z.object({
  ref: z.string(),
  label: z.string().optional(),
});
export type LandmarkLinkData = z.infer<typeof LandmarkLink>;

/**
 * Templated fan-out. Runs `query` (a glob, relative to the landmark's
 * directory) and emits one link per match.
 *
 * `template-ref` / `template-label` are placeholder strings substituted
 * per match: `${path}` is the matched card's path (relative to the
 * landmark dir); any other `${field}` reads that field from the matched
 * card's frontmatter (dotted paths allowed, e.g. `${exif.camera}`).
 * When omitted, `template-ref` defaults to the match's box path (leading
 * `/`) — see `core/landmark/resolve.ts`.
 *
 * `group` is the title of a collapsible submenu. When present, this
 * expand's matches stay grouped under that title (collapsed shows the
 * title + a child count) instead of flattening into the landmark's flat
 * link list. When omitted, results flatten inline as before.
 */
const LandmarkExpand = z.object({
  query: z.string(),
  group: z.string().optional(),
  order: LandmarkOrder.optional(),
  "template-ref": z.string().optional(),
  "template-label": z.string().optional(),
});
export type LandmarkExpandData = z.infer<typeof LandmarkExpand>;

/**
 * Chat-feature seed for chats opened from this landmark. Each key is a
 * feature name; only applied at session open. A retired `hq-dictation` or
 * `narration` key on an older card is stripped by the lenient parse and ignored.
 */
const LandmarkChatApp = z.object({
  prose: z.enum(["on", "off"]).optional(),
});
export type LandmarkChatAppData = z.infer<typeof LandmarkChatApp>;

/**
 * One opener: a single short line the person sees as a button and sends
 * verbatim. Validated rather than silently normalized — an opener is agent-
 * written text that compiles into AGENTS.md and renders as a button, so a
 * paragraph or a blank entry is a card error the boxholder should see, not
 * something to quietly trim away.
 */
const OPENER_MAX_LENGTH = 120;
const OpenerEntry = z
  .string()
  .refine((s) => s.trim() !== "", "an opener must not be blank")
  .refine((s) => !s.includes("\n"), "an opener must be a single line")
  .refine(
    (s) => s.trim().length <= OPENER_MAX_LENGTH,
    `an opener must be at most ${OPENER_MAX_LENGTH} characters`,
  );

/**
 * The root place's onboarding opener, installed on a new box's root landmark
 * (`installRootLandmark`). It sits under the box's first question in the
 * empty root chat (plan:front-door, Track A) and is phrased from the
 * person's side; the agent rewrites and eventually removes it as the box
 * comes into regular use. Talking is the box's least obvious input, so the
 * one stock opener is a walkthrough of it (the `what-can-you-do` skill).
 */
export const STOCK_ROOT_OPENERS: readonly string[] = [
  "Tell me about talking instead of typing.",
];

/**
 * Human-facing navigation role: the bookmark surface shown on the
 * Landmarks page. `openers` are the place's one-line first moves, shown on an
 * unstarted chat in the place; a place with none shows none.
 */
export const LandmarkNavigation = z.object({
  label: z.string().optional(),
  links: z.array(LandmarkLink).optional(),
  expand: z.array(LandmarkExpand).optional(),
  "chat-app": LandmarkChatApp.optional(),
  openers: z.array(OpenerEntry).optional(),
});
export type LandmarkNavigationData = z.infer<typeof LandmarkNavigation>;

/**
 * Filing-target role: marks the landmark's directory as a destination for
 * one or more *kinds* of content. `for` lists the kinds (e.g. `triage`,
 * `commentary`). `rules`/`procedure` are only meaningful when `for`
 * includes `triage`. `procedure` is a card ref — `{ ref: <box path> }`,
 * leading `/` (a landmark-dir-relative path still resolves) — to the
 * handler procedure run at the handle stage. `share` advertises the directory
 * as a native share-sheet save target.
 */
export const LandmarkDestination = z.object({
  for: z.array(z.string()),
  rules: z.string().optional(),
  "todo-question": z.string().trim().min(1).optional(),
  procedure: z.object({ ref: z.string() }).optional(),
});
export type LandmarkDestinationData = z.infer<typeof LandmarkDestination>;

/**
 * The place's intention: one line of inline Markdown saying what the next
 * piece of work here is. Single-line and non-blank, like an opener, with no
 * length cap (boxholder, 2026-11-09). No Markdown-shape rule: the renderer
 * shows inline content only, so a stray block marker renders as its text.
 */
const IntentionText = z
  .string()
  .refine((s) => s.trim() !== "", "an intention must not be blank")
  .refine((s) => !s.includes("\n"), "an intention must be a single line");

/**
 * `intention` on a landmark (plan:place-intention): `text` is the
 * line; `ref` is the optional prime card, a box path to the card the work
 * happens in, which arrival opens in place of the landmark. A hand-written
 * bare string means `{ text }`; serialization writes the object form.
 */
const LandmarkIntention = z.preprocess(
  (v) => (typeof v === "string" ? { text: v } : v),
  z.object({ text: IntentionText, ref: z.string().optional() }),
);
export type LandmarkIntentionData = z.infer<typeof LandmarkIntention>;

/**
 * `home` on a landmark (plan:app-cards, Track 2): the card that is the
 * front of this place, which arrival opens. Unlike `intention.ref` it does not
 * change with the work. Always `{ ref }`: `bbx mv` rewrites paths under `ref` keys
 * only, so a bare string would break when the card moves.
 */
const LandmarkHome = z.object({ ref: z.string() });

const landmarkFields = {
  navigation: LandmarkNavigation.optional(),
  destinations: z.array(LandmarkDestination).optional(),
  home: LandmarkHome.optional(),
  intention: LandmarkIntention.optional(),
  "system-theme": SystemThemeChoiceSchema.optional(),
};

/**
 * Standalone object schema for the landmark frontmatter, used by
 * lightweight readers (the landmarks router, triage-instructions, etc.)
 * that parse a landmark file directly rather than through the card
 * loader. Unknown keys (most global card fields, a stray `type:`) are stripped.
 *
 * `symbol` is the exception, admitted explicitly: it is a global field
 * (`GLOBAL_CARD_FIELDS`) that these readers must see, because a landmark's mark
 * lives there. Stripping it would make every landmark render as no symbol.
 *
 * `prominence` is admitted the same way: a written value describes the
 * *place*, not the file (the file itself is background by type — see
 * `LandmarkSchema`'s `prominence: "background"` below), and these readers
 * must see it to apply the `background` cascade.
 */
const LandmarkObject = z.object({
  ...landmarkFields,
  symbol: CardSymbol.optional(),
  prominence: Prominence.optional(),
});
const LightweightLandmarkObject = LandmarkObject.extend({ "system-theme": z.unknown().optional() });
export type LandmarkFields = z.infer<typeof LandmarkObject>;

export const LandmarkSchema: CardSchema = cardSchema("landmark", {
  brief: "Marks a notable directory",
  description: "Marks its directory as a notable spot — a curated navigation bookmark and/or a triage filing destination; one per directory",
  category: "authored",
  // A landmark stands for its directory: it never lists in a fold, and the
  // directory's identity is drawn from it instead
  // (plan:card-prominence, "Type defaults"). A written `prominence`
  // still means something — see LandmarkObject above — but it describes the
  // place, not this file.
  prominence: "background",
  // The body is the place summary the place page shows first. The lightweight
  // readers below parse frontmatter only, so they never see it.
  fields: { ...landmarkFields, body: body(z.string()) },
  searchable: false,
  instructions: `# Landmark Cards

A landmark marks a directory as a notable spot in the box — a hand-curated bookmark that can also be a triage destination. One per directory; the file lives inside the directory it describes, e.g. \`_content/recipes/Recipes.landmark.card\`. Directories without a landmark are invisible to the Landmarks page and to triage.

A landmark's YAML frontmatter carries one or more roles; at least one should be present. Its markdown body is the place summary.

An optional top-level \`system-theme\` selects the app chrome while this landmark is active. Use only the theme and stock identifiers documented in \`node_modules/beebox/box-docs/card-themes.md\`.

## \`navigation\` (human-facing surface)

\`\`\`yaml
symbol:                     # the card's mark — every card may carry one
  glyph: 🍳                 # emoji or a letter or two; OR src: /_content/recipes/images/portrait.webp for an image
navigation:
  label: Recipes            # short bookmark name; treat like a tab name, not a sentence
  links:                    # optional curated links to other cards
    - ref: /_content/recipes/Bread.recipe.card  # box path (leading /); validated
      label: the bread        # optional; falls back to the target's filename title
  expand:                   # optional templated fan-out
    - query: "*.recipe.card"  # glob, like bbx ls
      order: modified-desc    # alphabetical (default) | modified-desc | modified-asc
    - query: "**/*.image.card"
      group: Images           # optional: render matches as a collapsible submenu titled "Images"
  chat-app:                 # optional chat-feature seed for chats opened here
    prose: "off"
  openers:                  # optional one-line first moves for a chat here
    - What can I cook tonight?
\`\`\`

**Openers.** \`navigation.openers\` are one-line first moves, phrased from the person's side, shown as buttons on an unstarted chat in this place (and on the place's page); clicking one sends it as their message, which you receive as a \`<card-message>\` naming this landmark card. Each is a single non-blank line of at most 120 characters. A place with no \`openers\` shows none; it does not inherit the root's. When you build a place for a recurring job, you may add up to three for its standing first moves ("Log a new loan"). The root landmark's onboarding openers fade as the box is used: remove them once the person knows what the box is for, and in the same edit write its place summary (the body): two or three sentences in the person's words about what the box is for and what is in it. Openers never go on a briefing card.

\`ref\` and \`symbol.src\` are **box paths — write them with a leading \`/\`, from the box root**. A path relative to the landmark's directory still resolves (older landmarks are written that way), but new ones use the box path. \`expand\` \`query\` globs are the exception: they are queries, not refs, and always run relative to the landmark's directory.

In an \`expand\`, \`template-ref\` / \`template-label\` are placeholder strings substituted per match: \`\${path}\` is the matched card's path relative to the landmark's directory, any other \`\${field}\` reads that field from the matched card's frontmatter. When omitted, \`template-ref\` defaults to the match's box path. (\`template-ref\` is a \`\${…}\` substitution *pattern*, not a card ref — it is not stored under a \`ref\` key.)

Add \`group: <title>\` to an \`expand\` to keep its matches grouped as a **collapsible submenu** instead of flattening them into the flat link list. Collapsed, the group shows its title and a child count; expanded, it reveals the matched links. Use this for "all the X" globs (e.g. \`group: Images\` over \`**/*.image.card\`) that would otherwise flood the flat list. An expand without \`group\` flattens inline as before. Group children dedup within the group only — they are independent of the flat list and of other groups.

**Don't add a description or purpose field.** A bookmark seen many times shouldn't carry a paragraph explaining itself; where things stand goes in the place summary.

## Place summary (the body)

The place page shows the body first, above the place's cards. It says where things stand, in a few lines, with a link to the card behind each claim: who has what, what is next, what is unfinished. Keep it under about eight lines and don't re-list the cards; they are listed below it. For "where things stand", prefer this body over a separate entry-point doc.

It is for the person. The briefing is guidance for agents; \`contains:\` is a search sentence. Write the body when you make a place, and update it in the same turn as any change to the place's cards that makes it untrue.

Keep the person's words: link and quote their cards. A sentence the person wrote stays; ask before removing one.

## \`home\` (the card this place opens on)

\`\`\`yaml
home:
  ref: /_content/kitchen/Pantry.board.card   # add ?full=1 to open it alone on a wide screen
\`\`\`

Optional. Going to the place opens this card, ahead of the intention's card, a single entry point, and the place page; the place page lists it first. Use it when one card is the thing the person comes here to use, such as a board, a dashboard or a working list with its own view. A place can hold several such cards; \`home\` names the one to open on. It must be a card in the box. The box root ignores it. Set it when the person says which card a place should open on, or when you build a place around one card; the intention's \`ref\` stays for the current piece of work.

## \`intention\` (what to do next here)

\`\`\`yaml
intention:
  text: "Finish the *garden post*: the trellis paragraphs are in, the ending is not"
  ref: /_content/writing/Garden_Post.doc.card   # optional prime card: arrival opens it instead of the place page
\`\`\`

One per place, optional. \`text\` is a single non-blank line of inline Markdown (emphasis, links, emoji; anything richer goes in the body). It is shown first on the place page and as a strip beside any chat in the place; the person can hide it until it changes. \`ref\` is the **prime card**, the card the work happens in; when it is set and exists, going to the place opens that card instead of the place page or the entry point, unless the place has a \`home\`.

An intention is a track the person is already on. Set or clear it in the same turn you leave work in a place unfinished or finish what it named. Write one only from evidence of the person's choice: something they said they would do, a draft they were editing, a todo or question of theirs, or the standing job of a place that exists to process what arrives (its \`destinations\` rules say so). A card merely being present, incomplete, or newly arrived is not an intention, and work the person set aside on purpose is not either. With no such evidence, remove the field. When the person says the line is wrong, change it. The intention is "what next"; the body stays "where things stand"; openers are lines the person sends.

## \`destinations\` (agent-facing filing targets)

An optional \`todo-question\` asks a yes/no question about each routed item. A yes adds an ordinary agent-assigned todo for the scheduled todo review; omit it for filing only. This does not authorize extra actions or run an agent immediately.

For triage, destination rules explain scope and boundaries; \`_config/intake.guide.card\` governs decision policy. To repair a rule and test regressions, read \`node_modules/beebox/box-docs/triage-instructions.md\`.

\`\`\`yaml
destinations:
  - for: [triage]           # kinds: triage, commentary, and/or share
    rules: "Recipes — anything describing how to cook a dish."  # read by the triage agent
    procedure:                # handler run at the handle stage; a card ref ({ ref: <box path> })
      ref: /_config/procedures/archive-recipe.procedure.card
  - for: [commentary]       # a commentary-only spot needs neither rules nor procedure
  - for: [share]            # appears under "Save in" in the native iOS share sheet
\`\`\`

A pure routing target (an archive humans don't browse) can have only \`destinations\`; a pure bookmark can have only \`navigation\`.

**Dedup**: a card appearing in both a hand-listed \`links\` entry and an \`expand\` result shows once — hand-listed links come first.

## Derived links, and \`prominence\`

Most of a landmark's list is **derived**, not listed: every card under its directory carrying \`prominence: entry-point\` or \`prominence: primary\` appears automatically (entry points first, then primary cards, then nested landmarks, then \`expand\` results), and the walk stops at any subdirectory with its own landmark. So the way to surface a card in its own place is to mark the card, not to edit the landmark. \`links:\` is for what a card cannot say about itself: a target outside this directory, a contextual label, or a fixed position. A \`links:\` entry that duplicates a marked in-directory card is harmless (it shows once, listed first) and \`bbx validate\` notes it as a trim candidate.

A landmark card stands for its place, not for a file in it — it is \`background\` by type and never needs \`prominence\` written to be on the Landmarks page. The one value that means something on a landmark is \`prominence: background\`: the place is housekeeping (logs, imports, machinery), it leaves the Landmarks page and the place menu, and everything under it folds in Browse. \`entry-point\` or \`primary\` on a landmark is a lint warning; the place's entry point is a visitable card inside it.`,
  // A landmark is listed under its place's name, the same label the place
  // pill and the "Go to" buttons show; the filename is the fallback.
  summarize: (card, base) => ({ ...base, title: landmarkTitle({ label: card.navigation?.label, fallback: base.title }) }),
});

/** A landmark's display name: its `navigation.label` when it has one, else the fallback (its title or filename). */
function landmarkTitle(input: { label: string | undefined; fallback: string }): string {
  const label = input.label?.trim();
  return label === undefined || label === "" ? input.fallback : label;
}

export type Landmark = LandmarkFields;

/**
 * Parse a landmark card's raw text into its typed frontmatter, or null if
 * it has no frontmatter or fails validation. Used by readers that scan
 * landmark files directly (the landmarks router, triage-instructions,
 * list-destinations, feature seeds) instead of going through the card
 * loader.
 */
export function parseLandmarkFields(content: string): LandmarkFields | null {
  const split = splitCardContent(content);
  if (!split.hasFrontmatter) return null;
  let fm: unknown;
  try {
    fm = parseYaml(split.frontmatterText);
  } catch (_e) {
    return null;
  }
  const parsed = LightweightLandmarkObject.safeParse(fm ?? {});
  if (!parsed.success) return null;
  const theme = SystemThemeChoiceSchema.safeParse(parsed.data["system-theme"]);
  const { "system-theme": _untrustedTheme, ...roles } = parsed.data;
  void _untrustedTheme;
  return theme.success ? { ...roles, "system-theme": theme.data } : roles;
}

/**
 * Template for `bbx create` — produces a starter landmark with a `navigation`
 * role for the label and the card's own `symbol` group for the mark.
 *
 * Pass `symbol` for an emoji/text mark, or `symbolSrc` for an image box path
 * (leading `/`; a landmark-dir-relative path also resolves). `openers` become
 * `navigation.openers` (the root landmark gets `STOCK_ROOT_OPENERS`). `body`
 * is the place summary, written after the frontmatter block with one blank
 * line.
 */
export function createLandmarkTemplate(options: {
  label: string;
  symbol?: string;
  symbolSrc?: string;
  openers?: readonly string[];
  body?: string;
}): string {
  const navigation: Record<string, unknown> = { label: options.label };
  if (options.openers !== undefined) navigation["openers"] = [...options.openers];
  const fields: Record<string, unknown> = { navigation };
  if (typeof options.symbolSrc === "string" && options.symbolSrc !== "") {
    fields["symbol"] = { src: options.symbolSrc };
  } else if (typeof options.symbol === "string" && options.symbol !== "") {
    fields["symbol"] = { glyph: options.symbol };
  }
  return renderFrontmatterBlock(fields, options.body === undefined ? undefined : `\n${options.body}\n`);
}
