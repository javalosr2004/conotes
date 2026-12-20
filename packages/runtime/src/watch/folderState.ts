import { createHash } from "node:crypto";
import { readdir, readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { ignoreFileNames, ignoreRule, isMarkdownName } from "@conotes/core";
import type { IgnoreRule } from "@conotes/core";
import { otherSpelling, readCheckedEntry } from "@conotes/disk";

export const maxSyncedBytes = 20 * 1024 * 1024;

export interface KnownFile {
  hash: string;
  version: number | null;
  id: string | null;
  text: string | null;
}

export interface ReadFile {
  hash: string;
  text: string | null;
  id: string | null;
}

const idLine =
  /^\ufeff?---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?id:[ \t]*["']?([0-9a-f-]{36})["']?[ \t]*\r?\n/i;

const strictUtf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export function hashText(text: string | Buffer): string {
  return createHash("sha256").update(text).digest("hex");
}

export function utf8OrNull(bytes: Buffer): string | null {
  if (bytes.includes(0)) return null;
  try {
    return strictUtf8.decode(bytes);
  } catch {
    return null;
  }
}

export function textFile(path: string, text: string): ReadFile {
  return { hash: hashText(text), text, id: idOf(path, text) };
}

export function knownFile(file: ReadFile, version: number | null): KnownFile {
  return { hash: file.hash, version, id: file.id, text: file.text };
}

export function idOf(path: string, text: string): string | null {
  if (!isMarkdownName(path)) return null;
  return idLine.exec(text)?.[1]?.toLowerCase() ?? null;
}

export async function loadIgnored(folder: string): Promise<IgnoreRule> {
  const texts = await Promise.all(
    ignoreFileNames.map((name) =>
      readFile(join(folder, name), "utf8").catch(() => ""),
    ),
  );
  return ignoreRule(texts);
}

export async function readForSync(
  folder: string,
  path: string,
): Promise<ReadFile | "folder" | null> {
  try {
    const root = await realpath(folder);
    if ((await otherSpelling(root, path)) !== null) return null;
    const entry = await readCheckedEntry(join(root, path), maxSyncedBytes);
    if (entry === null) return null;
    if (entry.kind === "folder") return "folder";
    if (entry.bytes === null) {
      return {
        hash: `large:${String(entry.size)}:${String(entry.mtimeMs)}`,
        text: null,
        id: null,
      };
    }
    const text = utf8OrNull(entry.bytes);
    return text === null
      ? { hash: hashText(entry.bytes), text: null, id: null }
      : textFile(path, text);
  } catch {
    return null;
  }
}

export async function filesUnder(
  folder: string,
  start: string,
  ignored: IgnoreRule,
  folders?: Set<string>,
): Promise<string[]> {
  const entries = await readdir(join(folder, start), {
    withFileTypes: true,
  }).catch(() => []);
  const files: string[] = [];
  for (const entry of entries) {
    const path = start === "" ? entry.name : `${start}/${entry.name}`;
    if (ignored(path, entry.isDirectory())) continue;
    if (entry.isDirectory()) {
      folders?.add(path);
      files.push(...(await filesUnder(folder, path, ignored, folders)));
    } else if (entry.isFile()) files.push(path);
  }
  return files;
}
