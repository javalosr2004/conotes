import {
  isInstructionsPath,
  isMarkdownName,
  isTemplate,
  templatesFolder,
  withoutMarkdownExtension,
} from "@conotes/core";
import type { TreeEntry } from "@conotes/protocol";

export type FolderOrder = Readonly<Record<string, readonly string[]>>;

export interface TreeSource {
  entries: ReadonlyMap<string, TreeEntry>;
  order: FolderOrder;
}

export function nameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

export function folderOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? "" : path.slice(0, slash);
}

export function childFolderOf(entry: TreeEntry): string | null {
  if (entry.kind !== "page") return null;
  return withoutMarkdownExtension(entry.path);
}

export function isWithin(path: string, ancestor: TreeEntry): boolean {
  const folder = childFolderOf(ancestor);
  return (
    path === ancestor.path || (folder !== null && path.startsWith(folder + "/"))
  );
}

export function sortedChildren(
  tree: TreeSource,
  folder: string,
): readonly TreeEntry[] {
  const order = tree.order[folder] ?? [];
  const rank = new Map(order.map((name, index) => [name, index]));
  const children = [...tree.entries.values()].filter(
    (entry) => folderOf(entry.path) === folder,
  );
  return children.sort((a, b) => {
    const rankA = rank.get(nameOf(a.path));
    const rankB = rank.get(nameOf(b.path));
    if (rankA !== undefined && rankB !== undefined) return rankA - rankB;
    if (rankA !== undefined) return -1;
    if (rankB !== undefined) return 1;
    return a.title.localeCompare(b.title);
  });
}

export function sidebarChildren(
  tree: TreeSource,
  folder: string,
): readonly TreeEntry[] {
  return sortedChildren(tree, folder).filter((entry) => entry.kind !== "file");
}

export function pageChildren(
  tree: TreeSource,
  folder: string,
): readonly TreeEntry[] {
  return sortedChildren(tree, folder).filter((entry) => entry.kind === "page");
}

export function hasTemplates(tree: TreeSource): boolean {
  return (
    tree.entries.has(templatesFolder) ||
    tree.entries.has(`${templatesFolder}.md`)
  );
}

export function topRows(tree: TreeSource): readonly TreeEntry[] {
  return sidebarChildren(tree, "").filter(
    (entry) => entry.path !== templatesFolder,
  );
}

export function templatesOf(
  tree: TreeSource,
  folder: string = templatesFolder,
): readonly TreeEntry[] {
  const inside = pageChildren(tree, folder);
  return [
    ...inside.filter((entry) =>
      isTemplate(entry.path, (path) => tree.entries.has(path)),
    ),
    ...inside
      .filter((entry) => !isMarkdownName(entry.path))
      .flatMap((entry) => templatesOf(tree, entry.path)),
  ];
}

export function templateGroup(template: TreeEntry): string {
  const folders = folderOf(template.path).split("/").slice(1);
  return folders.length === 0 ? templatesFolder : folders.join(" / ");
}

export function fileChildren(
  tree: TreeSource,
  folder: string,
): readonly TreeEntry[] {
  return sortedChildren(tree, folder).filter((entry) => entry.kind !== "page");
}

export function parentOf(tree: TreeSource, path: string): TreeEntry | null {
  const folder = folderOf(path);
  if (folder === "") return null;
  return (
    tree.entries.get(`${folder}.md`) ??
    tree.entries.get(folder) ??
    [...tree.entries.values()].find(
      (entry) =>
        isMarkdownName(entry.path) &&
        withoutMarkdownExtension(entry.path) === folder,
    ) ??
    null
  );
}

export function ancestorsOf(tree: TreeSource, path: string): TreeEntry[] {
  const parent = parentOf(tree, path);
  return parent === null ? [] : [...ancestorsOf(tree, parent.path), parent];
}

export function entryById(tree: TreeSource, id: string): TreeEntry | undefined {
  for (const entry of tree.entries.values()) {
    if (entry.id === id) return entry;
  }
  return undefined;
}

export function entryByUrl(
  tree: TreeSource,
  urlPath: string,
): TreeEntry | undefined {
  const path = decodeURIComponent(urlPath.replace(/^\/+/, ""));
  if (path === "") return undefined;
  return tree.entries.get(`${path}.md`) ?? tree.entries.get(path);
}

export function urlFor(entry: TreeEntry): string {
  const path = withoutMarkdownExtension(entry.path);
  return "/" + path.split("/").map(encodeURIComponent).join("/");
}

export function firstPage(tree: TreeSource): TreeEntry | undefined {
  return pageChildren(tree, "").find(
    (entry) => entry.id !== null && !isInstructionsPath(entry.path),
  );
}
