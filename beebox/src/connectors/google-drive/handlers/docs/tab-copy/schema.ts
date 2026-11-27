// Shapes of the scratch Google Doc (the Docs API `body` and `lists`) that the
// tab copier reads, and of the `documents.batchUpdate` requests it emits.
// Objects are loose: the API returns far more keys than we read, and the
// validator needs the unread keys to report what it cannot reproduce.

import { z } from "zod";

const dimensionSchema = z.looseObject({ magnitude: z.number().optional(), unit: z.string().optional() });

export const paragraphStyleSchema = z.looseObject({
  namedStyleType: z.string().optional(),
  alignment: z.string().optional(),
  indentStart: dimensionSchema.optional(),
  indentEnd: dimensionSchema.optional(),
  indentFirstLine: dimensionSchema.optional(),
  spaceAbove: dimensionSchema.optional(),
  spaceBelow: dimensionSchema.optional(),
});
export type ParagraphStyle = z.infer<typeof paragraphStyleSchema>;

const textStyleSchema = z.looseObject({
  link: z.looseObject({ tabId: z.string().optional() }).optional(),
});
export type TextStyle = z.infer<typeof textStyleSchema>;

const paragraphElementSchema = z.looseObject({
  textRun: z.looseObject({ content: z.string(), textStyle: textStyleSchema.optional() }).optional(),
});

const paragraphSchema = z.looseObject({
  elements: z.array(paragraphElementSchema).optional(),
  paragraphStyle: paragraphStyleSchema.optional(),
  bullet: z.looseObject({ listId: z.string(), nestingLevel: z.number().optional() }).optional(),
});
export type Paragraph = z.infer<typeof paragraphSchema>;

export interface Table {
  rows: number;
  columns: number;
  tableRows: Array<{ tableCells: Array<{ content: StructuralElement[] }> }>;
}

export interface StructuralElement {
  paragraph?: Paragraph | undefined;
  table?: Table | undefined;
  sectionBreak?: unknown;
}

const tableSchema = z.looseObject({
  rows: z.number(),
  columns: z.number(),
  tableRows: z.array(
    z.looseObject({
      tableCells: z.array(z.looseObject({ content: z.array(z.lazy(() => structuralElementSchema)) })),
    }),
  ),
});

const structuralElementSchema: z.ZodType<StructuralElement> = z.looseObject({
  paragraph: paragraphSchema.optional(),
  table: tableSchema.optional(),
  sectionBreak: z.unknown().optional(),
});

export const scratchSchema = z.object({
  body: z.looseObject({ content: z.array(structuralElementSchema).optional() }),
  lists: z
    .record(
      z.string(),
      z.looseObject({
        listProperties: z
          .looseObject({
            nestingLevels: z.array(
              z.looseObject({ glyphType: z.string().optional(), glyphSymbol: z.string().optional() }),
            ),
          })
          .optional(),
      }),
    )
    .optional(),
});
export type ScratchLists = NonNullable<z.infer<typeof scratchSchema>["lists"]>;

export interface Range {
  startIndex: number;
  endIndex: number;
  tabId: string;
}

export type BulletPreset = "NUMBERED_DECIMAL_ALPHA_ROMAN" | "BULLET_DISC_CIRCLE_SQUARE" | "BULLET_CHECKBOX";

export type DocsRequest =
  | { insertText: { location: { index: number; tabId: string }; text: string } }
  | { insertTable: { rows: number; columns: number; location: { index: number; tabId: string } } }
  | { deleteParagraphBullets: { range: Range } }
  | { createParagraphBullets: { range: Range; bulletPreset: BulletPreset } }
  | { updateParagraphStyle: { range: Range; paragraphStyle: ParagraphStyle; fields: string } }
  | { updateTextStyle: { range: Range; textStyle: TextStyle; fields: "*" } };

export type TabCopyResult = { ok: true; requests: DocsRequest[] } | { ok: false; unsupported: string[] };
