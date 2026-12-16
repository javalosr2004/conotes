import { mkdir, open, readdir, rm, truncate } from "node:fs/promises";
import { savedChatEventSchema } from "@conotes/protocol";
import type { SavedChatEvent } from "@conotes/protocol";
import { readTextOrNull } from "../disk/files";
import { statePath } from "../workspace/workspaceFolder";

const idPattern =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/;

function chatPath(folder: string, chatId: string): string {
  return statePath(folder, "chats", `${chatId}.jsonl`);
}

function parsed(line: string): SavedChatEvent | null {
  try {
    const result = savedChatEventSchema.safeParse(JSON.parse(line));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export async function listChatIds(folder: string): Promise<string[]> {
  const names = await readdir(statePath(folder, "chats")).catch(
    (): string[] => [],
  );
  return names.flatMap((name) => idPattern.exec(name)?.[1] ?? []);
}

export async function readChatFile(
  folder: string,
  chatId: string,
): Promise<SavedChatEvent[]> {
  const text = (await readTextOrNull(chatPath(folder, chatId))) ?? "";
  return text.split("\n").flatMap((line) => parsed(line) ?? []);
}

export async function dropTornLine(
  folder: string,
  chatId: string,
): Promise<void> {
  const text = await readTextOrNull(chatPath(folder, chatId));
  if (text === null || text === "" || text.endsWith("\n")) return;
  const kept = text.slice(0, text.lastIndexOf("\n") + 1);
  await truncate(chatPath(folder, chatId), Buffer.byteLength(kept));
}

export async function appendChatEvents(
  folder: string,
  chatId: string,
  events: readonly SavedChatEvent[],
): Promise<void> {
  await mkdir(statePath(folder, "chats"), { recursive: true });
  const handle = await open(chatPath(folder, chatId), "a");
  try {
    await handle.appendFile(
      events.map((event) => `${JSON.stringify(event)}\n`).join(""),
    );
    await handle.datasync();
  } finally {
    await handle.close();
  }
}

export async function deleteChatFile(
  folder: string,
  chatId: string,
): Promise<void> {
  await rm(chatPath(folder, chatId), { force: true });
}
