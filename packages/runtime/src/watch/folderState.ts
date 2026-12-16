import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import ignore from "ignore";

export const maxSyncedBytes = 20 * 1024 * 1024;

export interface KnownFile {
  hash: string;
  version: number | null;
  id: string | null;
}

export interface ReadFile {
  hash: string;
  text: string | null;
  id: string | null;
}

const idLine =
  /^\ufeff?---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?id:[ \t]*["']?([0-9a-f-]{36})["']?[ \t]*\r?\n/i;

export function hashText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function idOf(path: string, text: string): string | null {
  if (!path.toLowerCase().endsWith(".md")) return null;
  return idLine.exec(text)?.[1]?.toLowerCase() ?? null;
}

export type Ignored = (path: string) => boolean;

export async function loadIgnored(folder: string): Promise<Ignored> {
  const rules = ignore();
  for (const name of [".gitignore", ".conotesignore"]) {
    rules.add(await readFile(join(folder, name), "utf8").catch(() => ""));
  }
  return (path) =>
    path.split("/").some((part) => part.startsWith(".")) || rules.ignores(path);
}

export async function readForSync(
  folder: string,
  path: string,
): Promise<ReadFile | "folder" | null> {
  try {
    const info = await stat(join(folder, path));
    if (info.isDirectory()) return "folder";
    if (info.size > maxSyncedBytes) {
      return {
        hash: `large:${info.size}:${info.mtimeMs}`,
        text: null,
        id: null,
      };
    }
    const text = await readFile(join(folder, path), "utf8");
    return { hash: hashText(text), text, id: idOf(path, text) };
  } catch {
    return null;
  }
}

export async function filesUnder(
  folder: string,
  start: string,
  ignored: Ignored,
): Promise<string[]> {
  const entries = await readdir(join(folder, start), {
    withFileTypes: true,
  }).catch(() => []);
  const files: string[] = [];
  for (const entry of entries) {
    const path = start === "" ? entry.name : `${start}/${entry.name}`;
    if (ignored(entry.isDirectory() ? `${path}/` : path)) continue;
    if (entry.isDirectory())
      files.push(...(await filesUnder(folder, path, ignored)));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}
