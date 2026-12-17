import assert from "node:assert/strict";
import { test } from "node:test";
import type { ThreadView } from "@conotes/protocol";
import {
  noComments,
  openCount,
  reduceComments,
  steppedThread,
  threadOrder,
  withCard,
} from "./commentsState";

function thread(id: string, from: number | null, resolved = false): ThreadView {
  return {
    id,
    resolved,
    anchor: { quote: id, before: "", after: "" },
    range: from === null ? null : { from, to: from + 2 },
    comments: [
      {
        id: crypto.randomUUID(),
        author: { kind: "person", userId: "local", name: "You" },
        body: `About ${id}`,
        createdAt: "2026-12-16T10:00:00.000Z",
      },
    ],
  };
}

const pageId = crypto.randomUUID();

const listed = reduceComments(noComments, {
  v: 1,
  type: "threads.listed",
  pageId,
  version: 3,
  threads: [
    thread("done", 1, true),
    thread("lower", 40),
    thread("gone", null),
    thread("upper", 5),
  ],
});

test("threads step in page order, detached ones after, resolved ones last", () => {
  assert.deepEqual(threadOrder(listed), ["upper", "lower", "gone", "done"]);
  assert.equal(openCount(listed), 3);
  assert.equal(steppedThread(listed, null, 1), "upper");
  assert.equal(steppedThread(listed, null, -1), "done");
  assert.equal(steppedThread(listed, "lower", 1), "gone");
  assert.equal(steppedThread(listed, "done", 1), "upper");
  assert.equal(steppedThread(listed, "upper", -1), "done");
  assert.equal(steppedThread(noComments, null, 1), null);
});

test("the open card survives threads arriving from the server", () => {
  const opened = withCard(listed, { kind: "thread", threadId: "lower" });
  const changed = reduceComments(opened, {
    v: 1,
    type: "thread.changed",
    pageId,
    version: 3,
    thread: thread("upper", 5, true),
  });
  assert.deepEqual(changed.card, { kind: "thread", threadId: "lower" });
  assert.equal(openCount(changed), 2);
});
