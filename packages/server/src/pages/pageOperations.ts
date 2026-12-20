import {
  isInstructionsPath,
  isMarkdownName,
  templatesFolder,
} from "@conotes/core";
import { mkdir, readdir, rename, writeFile } from "node:fs/promises";
import { join, posix } from "node:path";
import type { OrderFile } from "@conotes/protocol";
import type { WorkspaceAccess } from "../access/workspaceAccess";
import type { StateFiles } from "../disk/stateFiles";
import type { LivePages } from "../sync/livePages";
import { frontmatterOf, withFrontmatterField } from "../workspace/frontmatter";
import { readOrder, writeOrder } from "../workspace/order";
import { childrenFolder, joinPath, pageFilePath } from "../workspace/scanTree";
import type { FileCache, Tree, TreeItem } from "../workspace/scanTree";
import { RequestError } from "../workspace/requestError";
import { moveAppFiles } from "./appFiles";
import { pageTarget } from "../disk/realTarget";
import { freeFileName, freeStem, nameKey } from "./fileNames";
import { hrefTargets, relinkSteps, linkPaths } from "./links";
import type { PathMove } from "./links";

export interface OperationsContext {
  root: string;
  state: StateFiles;
  tree: () => Tree;
  cache: FileCache;
  pages: LivePages;
  rescan: () => Promise<void>;
  wrote: (path: string, content: string) => void;
  access: WorkspaceAccess;
}

export function itemAt(tree: Tree, path: string): TreeItem {
  const item = tree.byPath.get(path);
  if (item === undefined)
    throw new RequestError("not-found", `Nothing is at ${path} now`);
  return item;
}

export function folderOf(tree: Tree, parent: string | null): string {
  if (parent === null) return "";
  if (parent === templatesFolder) return templatesFolder;
  const item = itemAt(tree, parent);
  if (item.entry.kind !== "page") {
    throw new RequestError("bad-message", "Only pages hold other pages");
  }
  return childrenFolder(parent);
}

export async function takenNames(
  root: string,
  folder: string,
  except: readonly string[] = [],
): Promise<Set<string>> {
  const names = await readdir(join(root, folder)).catch((): string[] => []);
  const skip = new Set(except.map(nameKey));
  return new Set(names.map(nameKey).filter((name) => !skip.has(name)));
}

export async function placeInOrder(
  state: StateFiles,
  tree: Tree,
  folder: string,
  name: string,
  index: number | null,
  replacing: string | null = null,
): Promise<void> {
  const order = await readOrder(state.folder);
  const current = (tree.order.get(folder) ?? []).filter(
    (entry) => entry !== name && entry !== replacing,
  );
  const at = index === null ? current.length : Math.min(index, current.length);
  current.splice(at, 0, name);
  await writeOrder(state, { ...order, [folder]: current });
}

export async function removeFromOrder(
  state: StateFiles,
  folder: string,
  name: string,
): Promise<void> {
  const order = await readOrder(state.folder);
  const list = order[folder];
  if (!list?.includes(name)) return;
  await writeOrder(state, {
    ...order,
    [folder]: list.filter((entry) => entry !== name),
  });
}

function titleField(stem: string, title: string): string | null {
  return stem === title ? null : title;
}

export async function createPage(
  context: OperationsContext,
  pageId: string,
  parent: string | null,
  title: string,
): Promise<void> {
  const folder = folderOf(context.tree(), parent);
  await writeNewPage(context, pageId, folder, title, () => "");
}

export async function writeNewPage(
  context: OperationsContext,
  pageId: string,
  folder: string,
  title: string,
  sourceFor: (file: string) => string,
): Promise<string> {
  const tree = context.tree();
  if (tree.byId.has(pageId)) {
    throw new RequestError("bad-message", "That page id is taken");
  }
  const taken = await takenNames(context.root, folder);
  await mkdir(join(context.root, folder), { recursive: true });
  for (let attempt = 0; ; attempt += 1) {
    const stem = freeStem(title, taken);
    const name = `${stem}.md`;
    const path = joinPath(folder, name);
    const source = sourceFor(path);
    const head = frontmatterOf(source);
    const text =
      withFrontmatterField(
        withFrontmatterField(head, "id", pageId),
        "title",
        titleField(stem, title),
      ) + source.slice(head.length);
    context.wrote(path, text);
    try {
      await writeFile(join(context.root, path), text, { flag: "wx" });
    } catch (error) {
      const exists =
        error instanceof Error && "code" in error && error.code === "EEXIST";
      if (!exists || attempt >= 20) throw error;
      taken.add(nameKey(name));
      continue;
    }
    await placeInOrder(context.state, tree, folder, name, null);
    await context.rescan();
    return path;
  }
}

export async function persistPage(
  context: OperationsContext,
  item: TreeItem,
  title: string | null | undefined,
): Promise<void> {
  const id = item.entry.id;
  if (id === null) return;
  if (item.persisted && title === undefined) return;
  await context.pages.rewriteFrontmatter(id, (frontmatter) =>
    title === undefined
      ? frontmatter
      : withFrontmatterField(frontmatter, "title", title),
  );
}

export async function setPageIcon(
  context: OperationsContext,
  path: string,
  icon: string | null,
): Promise<void> {
  const item = itemAt(context.tree(), path);
  if (item.entry.kind !== "page" || item.entry.id === null) {
    throw new RequestError("bad-message", "Only pages have icons");
  }
  if ((item.entry.icon ?? null) === icon) return;
  await context.pages.rewriteFrontmatter(item.entry.id, (frontmatter) =>
    withFrontmatterField(frontmatter, "icon", icon),
  );
  await context.rescan();
}

export async function persistPageById(
  context: OperationsContext,
  pageId: string,
): Promise<TreeItem> {
  const item = context.tree().byId.get(pageId);
  if (item === undefined) throw new RequestError("not-found", "No such page");
  await persistPage(context, item, undefined);
  return item;
}

export async function persistRenumbered(
  context: OperationsContext,
  pageIds: readonly string[],
): Promise<void> {
  for (const pageId of pageIds) {
    await persistPageById(context, pageId).catch((error: unknown) => {
      console.error("Could not write a copied page's own id", error);
    });
  }
}

export function pathMove(from: string, to: string): PathMove {
  const fromFolder = childrenFolder(from);
  const toFolder = childrenFolder(to);
  return (path) => {
    if (path === from) return to;
    if (path === fromFolder) return toFolder;
    if (path.startsWith(`${fromFolder}/`)) {
      return toFolder + path.slice(fromFolder.length);
    }
    return null;
  };
}

function mentions(text: string, name: string): boolean {
  return text.includes(name) || text.includes(encodeURI(name));
}

function linkCandidates(
  context: OperationsContext,
  tree: Tree,
  moved: PathMove,
  oldName: string,
): { id: string; oldFile: string }[] {
  const candidates: { id: string; oldFile: string }[] = [];
  for (const item of tree.items) {
    if (item.entry.kind !== "page" || item.entry.id === null) continue;
    const file = pageFilePath(item.entry.path);
    const live = context.pages.liveDoc(item.entry.id);
    const text = context.cache.get(file)?.text;
    const relevant =
      moved(file) !== null ||
      (live !== null
        ? hrefTargets(live, file, linkPaths(tree)).some(
            (target) => moved(target) !== null,
          )
        : text !== undefined &&
          (mentions(text, oldName) || text.includes("[[")));
    if (relevant) candidates.push({ id: item.entry.id, oldFile: file });
  }
  return candidates;
}

async function relink(
  context: OperationsContext,
  candidates: readonly { id: string; oldFile: string }[],
  moved: PathMove,
  titles: { from: string; to: string },
  oldPaths: readonly string[],
): Promise<void> {
  const tree = context.tree();
  for (const { id, oldFile } of candidates) {
    const item = tree.byId.get(id);
    if (item === undefined) continue;
    const newFile = pageFilePath(item.entry.path);
    await context.pages.applyServerSteps(id, (page) =>
      relinkSteps(
        page.doc,
        oldFile,
        newFile,
        moved,
        (_target, title) => (title === titles.from ? titles.to : title),
        oldPaths,
        linkPaths(tree),
      ),
    );
  }
}

export async function relocate(
  context: OperationsContext,
  item: TreeItem,
  folder: string,
  name: string,
  title: string | null | undefined,
): Promise<void> {
  const tree = context.tree();
  const from = item.entry.path;
  const to = joinPath(folder, name);
  const isPage = item.entry.kind === "page";
  if (isPage) {
    await persistPage(context, item, title);
    const inside = `${childrenFolder(from)}/`;
    for (const child of tree.items) {
      const path = child.entry.path;
      if (!isMarkdownName(path) || !path.startsWith(inside)) continue;
      await persistPage(context, child, undefined);
    }
  }
  const moved = pathMove(
    isPage ? pageFilePath(from) : from,
    pageFile(to, isPage),
  );
  const oldName = posix.basename(childrenFolder(from));
  const candidates = linkCandidates(context, tree, moved, oldName);
  await mkdir(join(context.root, folder), { recursive: true });
  if (isPage) {
    await renameIfPresent(context.root, pageFilePath(from), pageFilePath(to));
    await renameIfPresent(
      context.root,
      childrenFolder(from),
      childrenFolder(to),
    );
  } else {
    const source = await pageTarget(context.root, from);
    await moveAppFiles(source.absolute, join(source.root, to));
  }
  await moveOrderKeys(context.state, childrenFolder(from), childrenFolder(to));
  await context.rescan();
  context.pages.syncPaths();
  await relink(
    context,
    candidates,
    moved,
    {
      from: item.entry.title,
      to: title ?? posix.basename(childrenFolder(to)),
    },
    linkPaths(tree),
  );
}

function pageFile(path: string, isPage: boolean): string {
  return isPage ? pageFilePath(path) : path;
}

async function renameIfPresent(
  root: string,
  from: string,
  to: string,
): Promise<void> {
  try {
    await rename(join(root, from), join(root, to));
  } catch (error) {
    if (!(
      error instanceof Error &&
      "code" in error &&
      error.code === "ENOENT"
    )) {
      throw error;
    }
  }
}

async function moveOrderKeys(
  state: StateFiles,
  from: string,
  to: string,
): Promise<void> {
  const order = await readOrder(state.folder);
  let changed = false;
  const next: OrderFile = {};
  for (const [folder, names] of Object.entries(order)) {
    const moved =
      folder === from || folder.startsWith(`${from}/`)
        ? to + folder.slice(from.length)
        : folder;
    changed ||= moved !== folder;
    next[moved] = names;
  }
  if (changed) await writeOrder(state, next);
}

export async function renameItem(
  context: OperationsContext,
  path: string,
  title: string,
): Promise<void> {
  const tree = context.tree();
  const item = itemAt(tree, path);
  if (item.entry.title === title) return;
  if (isInstructionsPath(path)) {
    throw new RequestError(
      "bad-message",
      "Agent instructions keep their name, which is how agents find them",
    );
  }
  const ownNames = [
    item.name,
    childrenFolder(item.name),
    `${childrenFolder(item.name)}.md`,
  ];
  const taken = await takenNames(context.root, item.folder, ownNames);
  const isPage = item.entry.kind === "page";
  const fresh = isPage
    ? `${freeStem(title, taken)}.md`
    : freeFileName(title.replaceAll("/", "-"), taken);
  const caseOnly = nameKey(fresh) === nameKey(item.name);
  if (caseOnly && !isPage) {
    throw new RequestError(
      "bad-message",
      "Mac and Windows treat names that differ only in capital letters as the same file. Choose a different name",
    );
  }
  const name = caseOnly ? item.name : fresh;
  const index = tree.order.get(item.folder)?.indexOf(item.name) ?? -1;
  await placeInOrder(
    context.state,
    tree,
    item.folder,
    name,
    index === -1 ? null : index,
    item.name,
  );
  await relocate(
    context,
    item,
    item.folder,
    name,
    isPage ? titleField(childrenFolder(name), title) : undefined,
  );
}

export async function moveItem(
  context: OperationsContext,
  path: string,
  parent: string | null,
  index: number,
): Promise<void> {
  const tree = context.tree();
  const item = itemAt(tree, path);
  const folder = folderOf(tree, parent);
  const own = childrenFolder(path);
  if (folder === own || folder.startsWith(`${own}/`)) {
    throw new RequestError("bad-message", "A page cannot move into itself");
  }
  if (folder === item.folder) {
    await placeInOrder(context.state, tree, folder, item.name, index);
    await context.rescan();
    return;
  }
  const taken = await takenNames(context.root, folder);
  const isPage = item.entry.kind === "page";
  const stem = isPage ? freeStem(childrenFolder(item.name), taken) : "";
  const name = isPage ? `${stem}.md` : freeFileName(item.name, taken);
  const shown = isInstructionsPath(path) ? stem : item.entry.title;
  const title = isPage ? titleField(stem, shown) : undefined;
  await placeInOrder(context.state, tree, folder, name, index);
  await removeFromOrder(context.state, item.folder, item.name);
  await relocate(context, item, folder, name, title);
}
