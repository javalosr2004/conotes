import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename } from "node:fs/promises";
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
