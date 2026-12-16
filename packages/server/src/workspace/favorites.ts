import { favoritesFileSchema } from "@conotes/protocol";
import type { FavoritesFile } from "@conotes/protocol";
import { readTextOrNull } from "../disk/files";
import type { StateFiles } from "../disk/stateFiles";
import { persistPage } from "../pages/pageOperations";
import type { OperationsContext } from "../pages/pageOperations";
import { RequestError } from "./requestError";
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
  state: StateFiles,
  pageId: string,
  favorite: boolean,
): Promise<FavoritesFile> {
  const current = await readFavorites(state.folder);
  const next = current.filter((id) => id !== pageId);
  if (favorite) next.push(pageId);
  await state.write("favorites.json", `${JSON.stringify(next, null, 2)}\n`);
  return next;
}

export async function markFavorite(
  context: OperationsContext,
  pageId: string,
  favorite: boolean,
): Promise<FavoritesFile> {
  const item = context.tree().byId.get(pageId);
  if (item === undefined) throw new RequestError("not-found", "No such page");
  if (favorite) await persistPage(context, item, undefined);
  return setFavorite(context.state, pageId, favorite);
}
