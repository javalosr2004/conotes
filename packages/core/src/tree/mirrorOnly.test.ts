import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { mirrorReport, mirrorUpdate } from "./mirrorOnly";

test("a local mirror accepts only its own shared files and never applies server state", () => {
  const file = {
    v: 1 as const,
    type: "file.update" as const,
    path: "Notes.md",
    seq: 1,
    content: "old",
    version: null,
  };
  assert.deepEqual(mirrorUpdate(file), file);
  for (const path of ["AGENTS.md", "folder/Agents.md", "Claude.md"])
    assert.deepEqual(mirrorUpdate({ ...file, path }), { ...file, path });
  assert.equal(mirrorUpdate({ ...file, mirror: "someone" }), null);
  const path = ".CoNotes/chats/private.jsonl";
  assert.equal(mirrorUpdate({ ...file, path, content: null }), null);
  assert.equal(
    mirrorUpdate({
      v: 1,
      type: "file.listed",
      path,
      size: 10,
      seq: 2,
      sha256: "0".repeat(64),
    }),
    null,
  );
  const caught = {
    v: 1 as const,
    type: "mirror.caughtUp" as const,
    seq: 2,
    epoch: randomUUID(),
    paths: [file.path, path],
  };
  assert.deepEqual(mirrorUpdate(caught), { ...caught, paths: [file.path] });
  assert.equal(
    mirrorUpdate({
      v: 1,
      type: "runtime.configure",
      change: { kind: "permissions", permissionDefault: "allow-all" },
    }),
    null,
  );
});

test("a local mirror reports no state paths, chat attribution or agent events", () => {
  const file = {
    v: 1 as const,
    type: "file.changed" as const,
    path: "Notes.md",
    content: "new",
    baseVersion: null,
  };
  assert.ok(mirrorReport(file));
  const by = { chatId: randomUUID(), turnId: randomUUID(), editId: null };
  assert.ok(!mirrorReport({ ...file, by }));
  const path = ".conotes/chats/private.jsonl";
  assert.ok(!mirrorReport({ ...file, path }));
  assert.ok(
    !mirrorReport({ v: 1, type: "file.moved", from: path, to: "Notes.md" }),
  );
  assert.ok(
    !mirrorReport({ v: 1, type: "file.moved", to: path, from: "Notes.md" }),
  );
  assert.ok(!mirrorReport({ v: 1, type: "state.changed", path }));
  assert.ok(
    !mirrorReport({
      v: 1,
      type: "session.ready",
      chatId: by.chatId,
      turnId: by.turnId,
      sessionId: "secret",
      resumed: false,
    }),
  );
});
