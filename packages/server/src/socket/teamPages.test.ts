import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { mentionMarkdown } from "@conotes/core";
import { localReplies, pageReply, pageRequest } from "./teamPages";

test("page requests allow ordinary threads and people, keeping jobs and approvals local", () => {
  const pageId = randomUUID();
  const chatId = randomUUID();
  const fields = {
    v: 1 as const,
    pageId,
    threadId: randomUUID(),
    commentId: randomUUID(),
    body: mentionMarkdown("Sam", { kind: "person", id: "sam" }),
    toAgent: null,
  };
  for (const allowLocal of [true, false]) {
    assert.ok(
      pageRequest(
        {
          ...fields,
          type: "comment.create",
          anchor: { before: "", after: "", quote: "Hello" },
        },
        allowLocal,
      ),
    );
    assert.ok(pageRequest({ ...fields, type: "comment.reply" }, allowLocal));
    assert.ok(
      pageRequest(
        {
          v: 1,
          type: "thread.resolve",
          pageId,
          threadId: fields.threadId,
          resolved: true,
        },
        allowLocal,
      ),
    );
    assert.ok(
      pageRequest(
        {
          v: 1,
          type: "page.steps",
          pageId,
          version: 1,
          clientId: "tab",
          steps: [
            {
              stepType: "replace",
              from: 1,
              to: 1,
              slice: {
                content: [
                  {
                    type: "text",
                    text: mentionMarkdown("Agent", {
                      kind: "agent",
                      id: "agent",
                    }),
                  },
                ],
              },
            },
          ],
        },
        allowLocal,
      ),
    );
    assert.throws(() => pageRequest({ v: 1, type: "access.list" }, allowLocal));
  }
  for (const message of [
    { v: 1, type: "chat.open", chatId },
    { v: 1, type: "job.delete", jobId: randomUUID() },
    {
      v: 1,
      type: "permission.answer",
      chatId,
      turnId: randomUUID(),
      requestId: "one",
      optionId: "allow",
    },
  ] as const) {
    assert.equal(pageRequest(message, true), false);
    assert.throws(() => pageRequest(message, false));
  }
});

test("each source has its own reply list and only pages can send previews", () => {
  assert.ok(pageReply({ v: 1, type: "favorites.changed", pageIds: [] }));
  assert.ok(!localReplies.has("favorites.changed"));
  assert.ok(
    pageReply({
      v: 1,
      type: "preview.text",
      pageId: randomUUID(),
      editId: "test",
      delta: "secret",
    }),
  );
  assert.ok(!pageReply({ v: 1, type: "jobs.listed", jobs: [] }));
  assert.ok(!pageReply({ v: 1, type: "chats.listed", chats: [] }));
  assert.ok(!pageReply({ v: 1, type: "runtimes.listed", runtimes: [] }));
  assert.ok(
    !pageReply({
      v: 1,
      type: "error",
      code: "forbidden",
      message: "No",
      request: "chat.send",
    }),
  );
  for (const type of [
    "chats.listed",
    "chat.event",
    "jobs.listed",
    "runtime.changed",
  ])
    assert.ok(localReplies.has(type));
  for (const type of ["preview.text", "page.steps", "unknown"])
    assert.ok(!localReplies.has(type));
});
