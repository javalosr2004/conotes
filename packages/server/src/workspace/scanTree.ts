import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { pageIconSchema, workspacePathSchema } from "@conotes/protocol";
import type { TreeEntry } from "@conotes/protocol";
import { frontmatterField, frontmatterOf } from "./frontmatter";
import {
  instructionsTitle,
  isInstructionsPath,
  isMarkdownName,
  withoutMarkdownExtension,
} from "@conotes/core";
import type { IgnoreRule } from "@conotes/core";
import { orderedNames, readOrder } from "./order";
import { derivedPageId, frontmatterPageId } from "./pageIds";

export interface TreeItem {
  entry: TreeEntry;
  persisted: boolean;
  folder: string;
  name: string;
}

export interface Tree {
  items: TreeItem[];
  byPath: Map<string, TreeItem>;
  byId: Map<string, TreeItem>;
  order: Map<string, string[]>;
}

interface CachedFile {
  ino: number;
  mtimeMs: number;
  size: number;
  birthtimeMs: number;
  text: string;
}

export type FileCache = Map<string, CachedFile>;

interface Candidate {
  item: TreeItem;
  claimedId: string | null;
  birthtimeMs: number;
}

export function emptyTree(): Tree {
  return { items: [], byPath: new Map(), byId: new Map(), order: new Map() };
}

export function joinPath(folder: string, name: string): string {
  return folder === "" ? name : `${folder}/${name}`;
}

export function childrenFolder(entryPath: string): string {
  return withoutMarkdownExtension(entryPath);
}

export function pageFilePath(entryPath: string): string {
  return isMarkdownName(entryPath) ? entryPath : `${entryPath}.md`;
}

function fileKind(name: string): TreeEntry["kind"] {
  if (isMarkdownName(name)) return "page";
  const lower = name.toLowerCase();
  return lower.endsWith(".html") || lower.endsWith(".svg")
    ? "artifact"
    : "file";
}

export async function cachedText(
  root: string,
  path: string,
  cache: FileCache,
): Promise<CachedFile> {
  const info = await stat(join(root, path));
  const known = cache.get(path);
  if (
    known?.ino === info.ino &&
    known.mtimeMs === info.mtimeMs &&
    known.size === info.size
  ) {
    return known;
  }
  const text = await readFile(join(root, path), "utf8");
  const file = {
    ino: info.ino,
    mtimeMs: info.mtimeMs,
    size: info.size,
    birthtimeMs: info.birthtimeMs,
    text,
  };
  cache.set(path, file);
  return file;
}

interface ScanContext {
  root: string;
  workspaceId: string;
  ignored: IgnoreRule;
  cache: FileCache;
  manualOrder: Record<string, string[]>;
  candidates: Candidate[];
  order: Map<string, string[]>;
  seenFiles: Set<string>;
}

async function scanFolder(context: ScanContext, folder: string): Promise<void> {
  const listing = await readdir(join(context.root, folder), {
    withFileTypes: true,
  }).catch(() => []);
  const visible = listing.filter((dirent) => {
    const path = joinPath(folder, dirent.name);
    return (
      workspacePathSchema.safeParse(path).success &&
      !context.ignored(path, dirent.isDirectory())
    );
  });
  const fileNames = new Set(
    visible.filter((dirent) => !dirent.isDirectory()).map((d) => d.name),
  );
  const folderNames = new Set(
    visible.filter((dirent) => dirent.isDirectory()).map((d) => d.name),
  );
  const pageStems = new Set(
    [...fileNames].filter(isMarkdownName).map(withoutMarkdownExtension),
  );
  const names = [
    ...fileNames,
    ...[...folderNames].filter((name) => !pageStems.has(name)),
  ];
  const ordered = orderedNames(names, context.manualOrder[folder]);
  context.order.set(folder, ordered);
  for (const name of ordered) {
    const path = joinPath(folder, name);
    const isFolder = folderNames.has(name) && !fileNames.has(name);
    const kind = isFolder ? "page" : fileKind(name);
    const item: TreeItem = {
      entry: { path, id: null, title: name, kind },
      persisted: false,
      folder,
      name,
    };
    let claimedId: string | null = null;
    let birthtimeMs = 0;
    if (kind !== "page") {
      const info = await stat(join(context.root, path)).catch(() => null);
      if (info !== null) {
        item.entry.version = `${String(info.size)}-${String(info.mtimeMs)}`;
      }
    } else {
      item.entry.title = withoutMarkdownExtension(name);
      if (!isFolder) {
        context.seenFiles.add(path);
        const file = await cachedText(context.root, path, context.cache);
        const frontmatter = frontmatterOf(file.text);
        claimedId = frontmatterPageId(frontmatter);
        birthtimeMs = file.birthtimeMs;
        const title = frontmatterField(frontmatter, "title");
        if (isInstructionsPath(name)) item.entry.title = instructionsTitle;
        else if (title) item.entry.title = title;
        const icon = pageIconSchema.safeParse(
          frontmatterField(frontmatter, "icon"),
        );
        if (icon.success) item.entry.icon = icon.data;
      }
    }
    context.candidates.push({ item, claimedId, birthtimeMs });
    const children = childrenFolder(name);
    if (kind === "page" && folderNames.has(children)) {
      await scanFolder(context, joinPath(folder, children));
    }
  }
}

function assignIds(
  workspaceId: string,
  candidates: Candidate[],
  previous: Tree | null,
  held: ReadonlyMap<string, string>,
): string[] {
  const claims = new Map<string, Candidate[]>();
  for (const candidate of candidates) {
    if (candidate.claimedId === null) continue;
    const list = claims.get(candidate.claimedId) ?? [];
    list.push(candidate);
    claims.set(candidate.claimedId, list);
  }
  for (const [id, list] of claims) {
    const before = previous?.byId.get(id)?.entry.path;
    const keeper =
      list.find((candidate) => candidate.item.entry.path === before) ??
      list.toSorted(
        (a, b) =>
          a.birthtimeMs - b.birthtimeMs ||
          a.item.entry.path.localeCompare(b.item.entry.path),
      )[0];
    if (keeper === undefined) continue;
    keeper.item.entry.id = id;
    keeper.item.persisted = true;
  }
  const renumbered: string[] = [];
  for (const { item, claimedId } of candidates) {
    if (item.entry.kind !== "page" || item.entry.id !== null) continue;
    const heldId = claimedId === null ? held.get(item.entry.path) : undefined;
    item.entry.id =
      heldId !== undefined && !claims.has(heldId)
        ? heldId
        : derivedPageId(workspaceId, item.entry.path);
    if (claimedId !== null) renumbered.push(item.entry.id);
  }
  return renumbered;
}

export function pageAtPath(
  tree: Tree,
  path: string,
): { pageId: string; path: string } | null {
  const item =
    tree.byPath.get(path) ?? tree.byPath.get(withoutMarkdownExtension(path));
  const pageId = item?.entry.id ?? null;
  return item === undefined || pageId === null
    ? null
    : { pageId, path: pageFilePath(item.entry.path) };
}

export function keepItems(tree: Tree, kept: readonly TreeItem[]): Tree {
  const added = kept.filter(
    (item) =>
      !tree.byPath.has(item.entry.path) &&
      item.entry.id !== null &&
      !tree.byId.has(item.entry.id),
  );
  if (added.length === 0) return tree;
  const byPath = new Map(tree.byPath);
  const byId = new Map(tree.byId);
  for (const item of added) {
    byPath.set(item.entry.path, item);
    if (item.entry.id !== null) byId.set(item.entry.id, item);
  }
  return { items: [...tree.items, ...added], byPath, byId, order: tree.order };
}

export async function scanTree(
  root: string,
  workspaceId: string,
  ignored: IgnoreRule,
  cache: FileCache,
  previous: Tree | null,
  held: ReadonlyMap<string, string> = new Map(),
): Promise<Tree & { renumbered: string[] }> {
  const context: ScanContext = {
    root,
    workspaceId,
    ignored,
    cache,
    manualOrder: await readOrder(root),
    candidates: [],
    order: new Map(),
    seenFiles: new Set(),
  };
  await scanFolder(context, "");
  for (const path of cache.keys()) {
    if (!context.seenFiles.has(path)) cache.delete(path);
  }
  const renumbered = assignIds(workspaceId, context.candidates, previous, held);
  const items = context.candidates.map((candidate) => candidate.item);
  const byId = new Map<string, TreeItem>();
  for (const item of items) {
    if (item.entry.id !== null) byId.set(item.entry.id, item);
  }
  return {
    items,
    byPath: new Map(items.map((item) => [item.entry.path, item])),
    byId,
    order: context.order,
    renumbered,
  };
}
