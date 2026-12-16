import { z } from "zod";
import { workspacePathSchema } from "../ids";

const fileNameSchema = z
  .string()
  .min(1)
  .max(255)
  .refine(
    (name) => !name.includes("/") && name !== "." && name !== "..",
    "order lists file names, not paths",
  );

const folderSchema = z.union([z.literal(""), workspacePathSchema]);

export const orderFileSchema = z.record(
  folderSchema,
  z
    .array(fileNameSchema)
    .refine(
      (names) => new Set(names).size === names.length,
      "a folder lists each name once",
    ),
);

export type OrderFile = z.infer<typeof orderFileSchema>;
