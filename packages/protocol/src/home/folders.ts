import { z } from "zod";

export const absolutePathSchema = z
  .string()
  .min(1)
  .max(4096)
  .refine(
    (path) => !path.includes("\0") && /^(\/|[A-Za-z]:[\\/]|\\\\)/.test(path),
    "paths on a computer are absolute",
  );

export const folderListRequestSchema = z.strictObject({
  path: absolutePathSchema.nullable(),
  hidden: z.boolean(),
  files: z.boolean(),
});

export const folderEntrySchema = z.strictObject({
  name: z
    .string()
    .min(1)
    .max(1024)
    .refine(
      (name) => !/[/\\\0]/.test(name) && name !== "." && name !== "..",
      "an entry is one name inside its folder",
    ),
  kind: z.enum(["folder", "file"]),
  link: z.boolean(),
});

export const folderListingSchema = z.strictObject({
  path: absolutePathSchema,
  parent: absolutePathSchema.nullable(),
  home: absolutePathSchema,
  entries: z.array(folderEntrySchema).max(2000),
  truncated: z.boolean(),
});

export const folderAnswerSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("listed"), listing: folderListingSchema }),
  z.strictObject({
    kind: z.literal("failed"),
    message: z.string().min(1).max(2000),
  }),
]);

export type FolderListRequest = z.infer<typeof folderListRequestSchema>;
export type FolderEntry = z.infer<typeof folderEntrySchema>;
export type FolderListing = z.infer<typeof folderListingSchema>;
export type FolderAnswer = z.infer<typeof folderAnswerSchema>;
