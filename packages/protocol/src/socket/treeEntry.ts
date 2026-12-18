import { z } from "zod";
import { pageIdSchema, workspacePathSchema } from "../ids";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const emoji = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;

function isOneEmoji(value: string): boolean {
  const [first, second] = graphemes.segment(value);
  return (
    first !== undefined &&
    second === undefined &&
    emoji.test(value) &&
    !/[\s\p{L}]/u.test(value)
  );
}

export const pageIconSchema = z.string().max(32).refine(isOneEmoji);

export const treeEntrySchema = z.strictObject({
  path: workspacePathSchema,
  id: pageIdSchema.nullable(),
  title: z.string(),
  kind: z.enum(["page", "artifact", "file"]),
  icon: pageIconSchema.optional(),
  version: z.string().max(64).optional(),
});

export type TreeEntry = z.infer<typeof treeEntrySchema>;
