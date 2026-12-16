import { z } from "zod";
import { itemIdSchema, pageIdSchema, turnIdSchema } from "../ids";
import { versionField } from "./envelope";

const previewAddress = {
  ...versionField,
  pageId: pageIdSchema,
  editId: itemIdSchema,
};

export const previewServerMessageSchemas = [
  z.strictObject({
    ...previewAddress,
    type: z.literal("preview.started"),
    turnId: turnIdSchema,
    version: z.int().nonnegative(),
    from: z.int().nonnegative(),
    to: z.int().nonnegative(),
  }),
  z.strictObject({
    ...previewAddress,
    type: z.literal("preview.text"),
    delta: z.string().min(1),
  }),
  z.strictObject({ ...previewAddress, type: z.literal("preview.ended") }),
] as const;
