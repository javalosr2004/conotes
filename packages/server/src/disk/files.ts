import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, open, readFile, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

export async function readTextOrNull(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

export async function ignoreMissing(work: Promise<unknown>): Promise<void> {
  try {
    await work;
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

export async function writeDurably(path: string, text: string): Promise<void> {
  const handle = await open(path, "w");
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
  text: string,
): Promise<string> {
  await mkdir(scratchFolder, { recursive: true });
  await mkdir(dirname(path), { recursive: true });
  const temporary = join(scratchFolder, randomUUID());
  await writeDurably(temporary, text);
  return temporary;
}

export async function writeAtomically(
  scratchFolder: string,
  path: string,
  text: string,
  replacing: () => void = () => undefined,
): Promise<void> {
  const temporary = await writeTemporary(scratchFolder, path, text);
  replacing();
  await rename(temporary, path);
}

async function hashOrNull(path: string): Promise<string | null> {
  const text = await readTextOrNull(path);
  return text === null ? null : sha256(text);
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
    if ((await hashOrNull(linked ? kept : path)) !== expected) return false;
    replacing();
    await rename(temporary, path);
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
