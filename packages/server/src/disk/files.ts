import { createHash, randomUUID } from "node:crypto";
import { renameSync, statSync } from "node:fs";
import type { Stats } from "node:fs";
import {
  link,
  mkdir,
  open,
  readFile,
  rename,
  rm,
  stat,
} from "node:fs/promises";
import { dirname, join } from "node:path";

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function codeOf(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : undefined;
}

function isMissing(error: unknown): boolean {
  return codeOf(error) === "ENOENT";
}

export async function missingAsNull<T>(work: Promise<T>): Promise<T | null> {
  try {
    return await work;
  } catch (error) {
    if (isMissing(error) || codeOf(error) === "ECHANGED") return null;
    throw error;
  }
}

export function readTextOrNull(path: string): Promise<string | null> {
  return missingAsNull(readFile(path, "utf8"));
}

export async function ignoreMissing(work: Promise<unknown>): Promise<void> {
  try {
    await work;
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

export async function writeDurably(
  path: string,
  text: string | Buffer,
  mode?: number,
): Promise<void> {
  const handle = await open(path, "w", mode);
  try {
    await handle.writeFile(text, "utf8");
    await handle.datasync();
  } finally {
    await handle.close();
  }
}

async function writeTemporary(
  scratchFolder: string,
  path: string,
  text: string | Buffer,
  mode?: number,
): Promise<string> {
  await mkdir(scratchFolder, { recursive: true });
  await mkdir(dirname(path), { recursive: true });
  const temporary = join(scratchFolder, randomUUID());
  await writeDurably(temporary, text, mode);
  return temporary;
}

export async function writeAtomically(
  scratchFolder: string,
  path: string,
  text: string | Buffer,
  replacing: () => void = () => undefined,
  mode?: number,
): Promise<void> {
  const temporary = await writeTemporary(scratchFolder, path, text, mode);
  replacing();
  await rename(temporary, path);
}

async function statOrNull(path: string): Promise<Stats | null> {
  try {
    return await stat(path);
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

async function hashOrNull(path: string): Promise<string | null> {
  const text = await readTextOrNull(path);
  return text === null ? null : sha256(text);
}

function sameFile(now: Stats | undefined, checked: Stats | null): boolean {
  if (now === undefined || checked === null) return now === undefined;
  return (
    now.ino === checked.ino &&
    now.size === checked.size &&
    now.mtimeMs === checked.mtimeMs
  );
}

export async function replaceUnchanged(
  scratchFolder: string,
  path: string,
  text: string,
  expected: string | null,
  replacing: () => void,
): Promise<boolean> {
  const temporary = await writeTemporary(scratchFolder, path, text);
  const kept = join(scratchFolder, randomUUID());
  try {
    const linked =
      expected !== null &&
      (await link(path, kept).then(
        () => true,
        (error: unknown) => {
          if (isMissing(error)) throw error;
          return false;
        },
      ));
    const checked = linked ? await stat(kept) : await statOrNull(path);
    if ((await hashOrNull(linked ? kept : path)) !== expected) return false;
    replacing();
    if (!sameFile(statSync(path, { throwIfNoEntry: false }), checked)) {
      return false;
    }
    renameSync(temporary, path);
    if (!linked || (await hashOrNull(kept)) === expected) return true;
    await rename(kept, path);
    return false;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  } finally {
    await rm(temporary, { force: true });
    await rm(kept, { force: true });
  }
}
