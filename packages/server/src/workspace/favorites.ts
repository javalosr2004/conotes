import { favoritesFileSchema } from "@conotes/protocol";
import type { FavoritesFile } from "@conotes/protocol";
import { readTextOrNull, writeAtomically } from "../disk/files";
import { statePath } from "./workspaceFolder";

export async function readFavorites(folder: string): Promise<FavoritesFile> {
  const text = await readTextOrNull(statePath(folder, "favorites.json"));
  if (text === null) return [];
  try {
    const parsed = favoritesFileSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export async function setFavorite(
  folder: string,
  pageId: string,
  favorite: boolean,
): Promise<FavoritesFile> {
  const current = await readFavorites(folder);
  const next = current.filter((id) => id !== pageId);
  if (favorite) next.push(pageId);
  await writeAtomically(
    statePath(folder, "tmp"),
    statePath(folder, "favorites.json"),
    `${JSON.stringify(next, null, 2)}\n`,
  );
  return next;
}
