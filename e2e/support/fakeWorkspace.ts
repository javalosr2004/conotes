import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { readPage } from "@conotes/core";
import { orderFileSchema } from "@conotes/protocol";
import type { OrderFile, TreeEntry } from "@conotes/protocol";
import type { HistoryEntry, TrashItem } from "./localProtocol";

export interface Doc {
  type: "doc";
  [key: string]: unknown;
}

export interface FakePage {
  doc: Doc;
  version: number;
  history: { entry: HistoryEntry; doc: Doc }[];
}

interface Trashed {
  item: TrashItem;
  entries: TreeEntry[];
}

export interface FakeWorkspace {
  id: string;
  name: string;
  entries: Map<string, TreeEntry>;
  sources: Map<string, string>;
  pages: Map<string, FakePage>;
  order: OrderFile;
  favorites: string[];
  trash: Trashed[];
}

export const fakeTimes = {
  now: "2026-12-15T12:00:00.000Z",
  earlier: "2026-12-15T09:05:00.000Z",
  yesterday: "2026-12-14T16:20:00.000Z",
};

export function stableId(text: string): string {
  const hex = createHash("sha1").update(text).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function emptyDoc(): Doc {
  return { type: "doc", content: [{ type: "paragraph" }] };
}

function docOf(markdown: string): Doc {
  const json: unknown = readPage(markdown).markdown.doc.toJSON();
  return { type: "doc", ...(typeof json === "object" ? json : {}) };
}

function firstBlocks(doc: Doc, count: number): Doc {
  const content = Array.isArray(doc.content) ? doc.content : [];
  return { ...doc, content: content.slice(0, count) };
}

function newPage(doc: Doc): FakePage {
  return {
    doc,
    version: 1,
    history: [
      {
        entry: { id: "v2", at: fakeTimes.earlier, by: "you", kind: "snapshot" },
        doc,
      },
      {
        entry: {
          id: "v1",
          at: fakeTimes.yesterday,
          by: "you",
          kind: "snapshot",
        },
        doc: firstBlocks(doc, 1),
      },
    ],
  };
}

export function nameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

export function folderOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? "" : path.slice(0, slash);
}

export function childFolder(entry: TreeEntry): string | null {
  if (entry.kind !== "page") return null;
  return entry.path.endsWith(".md") ? entry.path.slice(0, -3) : entry.path;
}

function kindOf(name: string): TreeEntry["kind"] {
  if (name.endsWith(".md")) return "page";
  if (name.endsWith(".svg") || name.endsWith(".html")) return "artifact";
  return "file";
}

function readOrder(folder: string): OrderFile {
  try {
    return orderFileSchema.parse(
      JSON.parse(readFileSync(join(folder, ".conotes", "order.json"), "utf8")),
    );
  } catch {
    return {};
  }
}

export function loadWorkspace(folder: string, name: string): FakeWorkspace {
  const workspace: FakeWorkspace = {
    id: stableId(`workspace:${name}`),
    name,
    entries: new Map(),
    sources: new Map(),
    pages: new Map(),
    order: readOrder(folder),
    favorites: [],
    trash: [],
  };
  const walk = (relative: string): void => {
    const names = readdirSync(join(folder, relative)).filter(
      (entry) => !entry.startsWith("."),
    );
    for (const fileName of names) {
      const path = relative === "" ? fileName : `${relative}/${fileName}`;
      const absolute = join(folder, path);
      if (statSync(absolute).isDirectory()) {
        if (!names.includes(`${fileName}.md`)) {
          workspace.entries.set(path, {
            path,
            id: null,
            title: fileName,
            kind: "page",
          });
        }
        walk(path);
        continue;
      }
      const kind = kindOf(fileName);
      const id = kind === "page" ? stableId(path) : null;
      const title = kind === "page" ? fileName.slice(0, -3) : fileName;
      workspace.entries.set(path, { path, id, title, kind });
      workspace.sources.set(path, absolute);
      if (id !== null) {
        workspace.pages.set(id, newPage(docOf(readFileSync(absolute, "utf8"))));
      }
    }
  };
  walk("");
  return workspace;
}

export function sortedChildren(
  workspace: FakeWorkspace,
  folder: string,
): TreeEntry[] {
  const ranks = workspace.order[folder] ?? [];
  const rank = (entry: TreeEntry): number => {
    const at = ranks.indexOf(nameOf(entry.path));
    return at === -1 ? ranks.length : at;
  };
  return [...workspace.entries.values()]
    .filter((entry) => folderOf(entry.path) === folder && entry.kind !== "file")
    .sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title));
}

export function freePath(
  workspace: FakeWorkspace,
  folder: string,
  title: string,
): string {
  const prefix = folder === "" ? "" : `${folder}/`;
  for (let count = 1; ; count += 1) {
    const path = `${prefix}${count === 1 ? title : `${title} ${count}`}.md`;
    if (!workspace.entries.has(path)) return path;
  }
}

export function subtree(
  workspace: FakeWorkspace,
  entry: TreeEntry,
): TreeEntry[] {
  const folder = childFolder(entry);
  return [...workspace.entries.values()].filter(
    (other) =>
      other.path === entry.path ||
      (folder !== null &&
        (other.path === folder || other.path.startsWith(`${folder}/`))),
  );
}

export function relocate(
  workspace: FakeWorkspace,
  entry: TreeEntry,
  newPath: string,
  title: string,
): { removed: string[]; upserted: TreeEntry[] } {
  const oldFolder = childFolder(entry) ?? entry.path;
  const newFolder = newPath.endsWith(".md") ? newPath.slice(0, -3) : newPath;
  const moving = subtree(workspace, entry);
  const removed = moving.map((other) => other.path);
  const upserted = moving.map((other) => {
    const path =
      other.path === entry.path
        ? newPath
        : newFolder + other.path.slice(oldFolder.length);
    return {
      ...other,
      path,
      title: other.path === entry.path ? title : other.title,
    };
  });
  for (const path of removed) workspace.entries.delete(path);
  for (const other of upserted) {
    workspace.entries.set(other.path, other);
    const source = workspace.sources.get(
      removed[upserted.indexOf(other)] ?? "",
    );
    if (source !== undefined) workspace.sources.set(other.path, source);
  }
  const oldList = workspace.order[folderOf(entry.path)];
  if (oldList !== undefined) {
    workspace.order[folderOf(entry.path)] = oldList.filter(
      (name) => name !== nameOf(entry.path),
    );
  }
  const childOrder = workspace.order[oldFolder];
  if (childOrder !== undefined && oldFolder !== newFolder) {
    workspace.order = Object.fromEntries(
      Object.entries(workspace.order).map(([folder, names]) => [
        folder === oldFolder ? newFolder : folder,
        names,
      ]),
    );
  }
  return { removed, upserted };
}

export function placeInOrder(
  workspace: FakeWorkspace,
  path: string,
  index: number,
): void {
  const folder = folderOf(path);
  const names = sortedChildren(workspace, folder)
    .map((entry) => nameOf(entry.path))
    .filter((name) => name !== nameOf(path));
  names.splice(Math.min(index, names.length), 0, nameOf(path));
  workspace.order[folder] = names;
}

export function docText(doc: unknown): string {
  if (typeof doc !== "object" || doc === null) return "";
  const text = "text" in doc && typeof doc.text === "string" ? doc.text : "";
  const content =
    "content" in doc && Array.isArray(doc.content) ? doc.content : [];
  const inner: string[] = content.map((child: unknown) => docText(child));
  const isBlock = !("text" in doc);
  return text + inner.join(isBlock ? " " : "");
}
