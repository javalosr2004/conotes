import { dirname, join } from "node:path";
import { pageBody, quotedText } from "@conotes/core";
import { readCheckedFile } from "@conotes/disk";
import type { TurnInput } from "@conotes/protocol";
import type { ChatSession } from "./chatSessions";
import { realOf, within } from "./pathRoots";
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

async function instructionsIn(
  folder: string,
  path: string,
): Promise<{ text: string; size: number }> {
  const root = await realOf(folder);
  const real = await realOf(join(folder, path));
  if (root === null || real === null || within(root, real) === null)
    return { text: "", size: 0 };
  const bytes = await readCheckedFile(real).catch(() => null);
  const text = pageBody(bytes?.toString("utf8") ?? "", true).trim();
  return { text, size: bytes?.length ?? 0 };
}

export async function agentsNote(
  chat: Pick<ChatSession, "toldAgentsFiles">,
  resumed: boolean,
  folder: string,
  input: TurnInput,
  loadsItselfUpTo: number,
): Promise<string> {
  const told = chat.toldAgentsFiles;
  if (!resumed) told.clear();
  let note = "";
  for (const path of placesFor(folder, input)) {
    const { text, size } = await instructionsIn(folder, path);
    if (text === (told.get(path) ?? "")) continue;
    told.set(path, text);
    if (!resumed && path === fileName && size <= loadsItselfUpTo) continue;
    note +=
      text === ""
        ? `${quotedText(path)} no longer holds instructions.\n\n`
        : `Follow these instructions from ${quotedText(path)} for everything in its folder. Where two such files disagree, the one closest to the page wins.\n<instructions>\n${text}\n</instructions>\n\n`;
  }
  return note;
}
