import type { Dirent } from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import type {
  FolderAnswer,
  FolderEntry,
  FolderListRequest,
} from "@conotes/protocol";

const maxEntries = 2000;

const byName = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

function codeOf(error: unknown): string {
  return error instanceof Error && "code" in error ? String(error.code) : "";
}

function failure(error: unknown): FolderAnswer {
  const code = codeOf(error);
  const message =
    code === "ENOENT"
      ? "That folder does not exist"
      : code === "ENOTDIR"
        ? "That is not a folder"
        : code === "EACCES" || code === "EPERM"
          ? "You cannot read that folder"
          : "Could not read that folder";
  return { kind: "failed", message };
}

function kindOf(item: {
  isDirectory: () => boolean;
  isFile: () => boolean;
}): FolderEntry["kind"] | null {
  if (item.isDirectory()) return "folder";
  return item.isFile() ? "file" : null;
}

async function entryOf(
  folder: string,
  item: Dirent,
): Promise<FolderEntry | null> {
  const link = item.isSymbolicLink();
  const target = link
    ? await stat(join(folder, item.name)).catch(() => null)
    : item;
  const kind = target === null ? null : kindOf(target);
  return kind === null ? null : { name: item.name, kind, link };
}

export async function listFolder(
  request: FolderListRequest,
  home: string,
): Promise<FolderAnswer> {
  try {
    const path = await realpath(request.path ?? home);
    if (!(await stat(path)).isDirectory()) {
      return { kind: "failed", message: "That is not a folder" };
    }
    const items = (await readdir(path, { withFileTypes: true })).filter(
      (item) => request.hidden || !item.name.startsWith("."),
    );
    const entries = (
      await Promise.all(items.map((item) => entryOf(path, item)))
    ).filter(
      (entry): entry is FolderEntry =>
        entry !== null && (request.files || entry.kind === "folder"),
    );
    entries.sort(
      (a, b) =>
        Number(a.kind === "file") - Number(b.kind === "file") ||
        byName.compare(a.name, b.name),
    );
    const parent = dirname(path);
    return {
      kind: "listed",
      listing: {
        path,
        parent: parent === path ? null : parent,
        home: await realpath(home).catch(() => home),
        entries: entries.slice(0, maxEntries),
        truncated: entries.length > maxEntries,
      },
    };
  } catch (error) {
    return failure(error);
  }
}
