import { readdir } from "node:fs/promises";
import { threadsFileSchema } from "@conotes/protocol";
import type { Thread } from "@conotes/protocol";
import type { StateFiles } from "../disk/stateFiles";

export async function readThreads(
  state: StateFiles,
  pageId: string,
): Promise<Thread[]> {
  const text = await state.read(`threads/${pageId}.json`);
  if (text === null) return [];
  try {
    const parsed = threadsFileSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data.threads : [];
  } catch {
    return [];
  }
}

export async function writeThreads(
  state: StateFiles,
  pageId: string,
  threads: readonly Thread[],
): Promise<void> {
  await state.write(
    `threads/${pageId}.json`,
    `${JSON.stringify({ threads }, null, 2)}\n`,
  );
}

export async function threadPageIds(state: StateFiles): Promise<string[]> {
  const names = await readdir(state.path("threads")).catch((): string[] => []);
  return names.flatMap((name) =>
    name.endsWith(".json") ? [name.slice(0, -".json".length)] : [],
  );
}
