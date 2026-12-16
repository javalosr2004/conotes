import { readdir } from "node:fs/promises";
import { savedChatEventSchema } from "@conotes/protocol";
import type { SavedChatEvent } from "@conotes/protocol";
import type { StateFiles } from "../disk/stateFiles";

const idPattern =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/;

function chatPath(chatId: string): string {
  return `chats/${chatId}.jsonl`;
}

function parsed(line: string): SavedChatEvent | null {
  try {
    const result = savedChatEventSchema.safeParse(JSON.parse(line));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export async function listChatIds(state: StateFiles): Promise<string[]> {
  const names = await readdir(state.path("chats")).catch((): string[] => []);
  return names.flatMap((name) => idPattern.exec(name)?.[1] ?? []);
}

export async function readChatFile(
  state: StateFiles,
  chatId: string,
): Promise<SavedChatEvent[]> {
  const text = (await state.read(chatPath(chatId))) ?? "";
  return text.split("\n").flatMap((line) => parsed(line) ?? []);
}

export async function dropTornLine(
  state: StateFiles,
  chatId: string,
): Promise<void> {
  const text = await state.read(chatPath(chatId));
  if (text === null || text === "" || text.endsWith("\n")) return;
  await state.write(
    chatPath(chatId),
    text.slice(0, text.lastIndexOf("\n") + 1),
  );
}

export async function appendChatEvents(
  state: StateFiles,
  chatId: string,
  events: readonly SavedChatEvent[],
): Promise<void> {
  await state.append(
    chatPath(chatId),
    events.map((event) => `${JSON.stringify(event)}\n`).join(""),
  );
}

export async function deleteChatFile(
  state: StateFiles,
  chatId: string,
): Promise<void> {
  await state.remove(chatPath(chatId));
}
