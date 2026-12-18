import { lstat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { quotedText } from "@conotes/core";
import type { TurnInput } from "@conotes/protocol";
import type { ChatSession } from "./chatSessions";
import { workspacePath } from "./toolCalls";

const fileName = "AGENTS.md";

function placesFor(folder: string, input: TurnInput): string[] {
  const page = "page" in input ? (input.page?.path ?? "") : "";
  const inside = workspacePath(folder, page === "" ? fileName : page);
  const places = [fileName];
  for (
    let parent = dirname(inside ?? fileName);
    parent !== ".";
    parent = dirname(parent)
  ) {
    places.splice(1, 0, `${parent}/${fileName}`);
  }
  return places;
}

export async function agentsNote(
  chat: Pick<ChatSession, "toldAgentsFiles">,
  resumed: boolean,
  folder: string,
  input: TurnInput,
): Promise<string> {
  if (!resumed) chat.toldAgentsFiles.clear();
  const untold = placesFor(folder, input).filter(
    (path) => !chat.toldAgentsFiles.has(path),
  );
  const found = await Promise.all(
    untold.map((path) => lstat(join(folder, path)).catch(() => null)),
  );
  const paths = untold.filter((_, index) => found[index]?.isFile() === true);
  if (paths.length === 0) return "";
  for (const path of paths) chat.toldAgentsFiles.add(path);
  return `Instructions for agents are in ${paths.map(quotedText).join(" and ")}. Read them first. Each covers everything in its folder, and the closest one to a page wins.\n\n`;
}
