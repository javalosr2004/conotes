import { createHash } from "node:crypto";
import { inboxFileSchema } from "@conotes/protocol";
import type { InboxFile } from "@conotes/protocol";
import type { StateFiles } from "../disk/stateFiles";

function inboxPath(userId: string): string {
  const name = createHash("sha256").update(userId).digest("hex").slice(0, 32);
  return `inbox/${name}.json`;
}

export async function readInbox(
  state: StateFiles,
  userId: string,
  since: string,
): Promise<InboxFile> {
  const text = await state.read(inboxPath(userId));
  try {
    const parsed = inboxFileSchema.safeParse(JSON.parse(text ?? ""));
    if (parsed.success) return parsed.data;
  } catch {
    if (text !== null) console.error("An inbox file was not JSON; it restarts");
  }
  const fresh = { since, seen: {}, notices: [] };
  await writeInbox(state, userId, fresh);
  return fresh;
}

export async function writeInbox(
  state: StateFiles,
  userId: string,
  file: InboxFile,
): Promise<void> {
  await state.write(inboxPath(userId), `${JSON.stringify(file, null, 2)}\n`);
}
