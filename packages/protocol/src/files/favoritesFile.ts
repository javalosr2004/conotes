import { z } from "zod";
import { pageIdSchema } from "../ids";

export const favoritesFileSchema = z
  .array(pageIdSchema)
  .refine(
    (ids) => new Set(ids).size === ids.length,
    "a page is a favorite once",
  );

export type FavoritesFile = z.infer<typeof favoritesFileSchema>;
