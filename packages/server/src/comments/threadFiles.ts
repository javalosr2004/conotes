import { readdir } from "node:fs/promises";
import { threadsFileSchema } from "@conotes/protocol";
import type { Thread } from "@conotes/protocol";
import { readTextOrNull, writeAtomically } from "../disk/files";
import { statePath } from "../workspace/workspaceFolder";

export async function readThreads(
  folder: string,
  pageId: string,
): Promise<Thread[]> {
  const text = await readTextOrNull(
    statePath(folder, "threads", `${pageId}.json`),
  );
  if (text === null) return [];
  try {
    const parsed = threadsFileSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data.threads : [];
  } catch {
    return [];
  }
}

export async function writeThreads(
  folder: string,
  pageId: string,
  threads: readonly Thread[],
): Promise<void> {
  await writeAtomically(
    statePath(folder, "tmp"),
    statePath(folder, "threads", `${pageId}.json`),
    `${JSON.stringify({ threads }, null, 2)}\n`,
  );
}

export async function threadPageIds(folder: string): Promise<string[]> {
  const names = await readdir(statePath(folder, "threads")).catch(
    (): string[] => [],
  );
  return names.flatMap((name) =>
    name.endsWith(".json") ? [name.slice(0, -".json".length)] : [],
  );
}
