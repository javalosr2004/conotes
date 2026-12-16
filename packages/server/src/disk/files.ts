import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, rm } from "node:fs/promises";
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

export async function writeAtomically(
  scratchFolder: string,
  path: string,
  text: string,
  stillWanted: () => boolean = () => true,
): Promise<boolean> {
  await mkdir(scratchFolder, { recursive: true });
  await mkdir(dirname(path), { recursive: true });
  const temporary = join(scratchFolder, randomUUID());
  await writeDurably(temporary, text);
  if (!stillWanted()) {
    await rm(temporary, { force: true });
    return false;
  }
  await rename(temporary, path);
  return true;
}
