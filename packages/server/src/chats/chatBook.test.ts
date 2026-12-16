import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { StateFiles } from "../disk/stateFiles";
import { makeWorkspace } from "../testing/workspaceFolder";
import { ChatBook, now } from "./chatBook";
import { listChatIds } from "./chatFiles";

const agent = { runtimeId: "mac", agent: "fake" };

test("only open, busy and recently used chats stay in memory", async () => {
  const folder = await makeWorkspace({});
  const book = new ChatBook(await StateFiles.load(folder), () => []);
  const chatIds: string[] = [];
  for (let index = 0; index < 40; index += 1) {
    const chatId = randomUUID();
    const turnId = randomUUID();
    chatIds.push(chatId);
    await book.create(
      chatId,
      {
        type: "chat.created",
        at: now(),
        title: `Chat ${String(index)}`,
        owner: "ana",
        agent,
      },
      true,
    );
    await book.append(
      chatId,
      {
        type: "turn.queued",
        turnId,
        at: now(),
        startedBy: "ana",
        agent,
        trigger: { kind: "message", text: "Go", context: null },
      },
      { type: "turn.started", turnId, at: now() },
      { type: "text", turnId, at: now(), text: "Done." },
      { type: "turn.finished", turnId, at: now(), stopReason: "end_turn" },
    );
  }
  const busy = randomUUID();
  await book.append(chatIds[0] ?? "", {
    type: "turn.queued",
    turnId: busy,
    at: now(),
    startedBy: "ana",
    agent,
    trigger: { kind: "message", text: "Wait", context: null },
  });
  assert.ok(book.loadedCount() <= 17, String(book.loadedCount()));
  assert.equal(book.summaries("ana").length, 40);
  assert.deepEqual(
    book.busyStates().map((state) => state.chatId),
    [chatIds[0]],
  );
  const old = await book.state(chatIds[1] ?? "");
  assert.deepEqual(
    old?.turns.map((turn) => [turn.status, turn.parts.length]),
    [["finished", 1]],
  );
  assert.equal(old.title, "Chat 1");
});

test("an event that arrives while a chat is being deleted does not bring its file back", async () => {
  const folder = await makeWorkspace({});
  const files = await StateFiles.load(folder);
  const book = new ChatBook(files, () => []);
  const chatId = randomUUID();
  await book.create(
    chatId,
    { type: "chat.created", at: now(), title: "Gone", owner: "ana", agent },
    true,
  );
  const removing = book.remove(chatId);
  const appending = book
    .append(chatId, { type: "chat.renamed", at: now(), title: "Late" })
    .catch(() => undefined);
  await Promise.all([removing, appending]);
  assert.deepEqual(await listChatIds(files), []);
});
