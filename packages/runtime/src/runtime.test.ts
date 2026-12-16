import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { runtimeSettingsFileSchema } from "@conotes/protocol";
import { fakeScenarios } from "./agents/fake/scenarios";
import { RuntimeHarness } from "./testing/runtimeHarness";

const roadmapEdit = {
  path: "Roadmap.md",
  find: "Ship the editor.",
};

test("the runtime says hello with every agent and keeps its settings in the home folder", async () => {
  const harness = await RuntimeHarness.start({
    fake: { scenario: fakeScenarios.reply },
  });
  const hello = await harness.wait("runtime.hello");
  const saved = runtimeSettingsFileSchema.parse(
    JSON.parse(
      await readFile(join(harness.home, ".conotes", "runtime.json"), "utf8"),
    ),
  );
  assert.equal(hello.runtimeId, saved.id);
  assert.equal(hello.status.permissionDefault, "ask");
  assert.equal(hello.status.folder, harness.folder);
  assert.deepEqual(
    hello.status.agents.map(({ id, state }) => [id, state]),
    [["fake", "ready"]],
  );

  harness.send({
    v: 1,
    type: "runtime.configure",
    change: { kind: "permissions", permissionDefault: "allow-all" },
  });
  harness.send({
    v: 1,
    type: "runtime.configure",
    change: {
      kind: "agent.add",
      agent: "mine",
      name: "Mine",
      command: [process.execPath],
    },
  });
  harness.send({
    v: 1,
    type: "runtime.configure",
    change: { kind: "agent.enable", agent: "fake", enabled: false },
  });
  const status = await harness.wait(
    "runtime.status",
    (message) =>
      message.status.permissionDefault === "allow-all" &&
      message.status.agents.length === 2 &&
      message.status.agents[0]?.state === "off",
  );
  assert.deepEqual(
    status.status.agents.map(({ id, state, custom }) => [id, state, custom]),
    [
      ["fake", "off", false],
      ["mine", "ready", true],
    ],
  );
  const again = await harness.restart({
    fake: { scenario: fakeScenarios.reply },
  });
  assert.equal(again.id, hello.runtimeId);
  assert.equal(again.status().permissionDefault, "allow-all");
});

test("a reply streams as text deltas and two chats run at once on one agent", async () => {
  const harness = await RuntimeHarness.start({
    fake: { scenario: fakeScenarios.slow },
  });
  const chats = [randomUUID(), randomUUID()];
  const first = harness.startTurn(chats[0] ?? "", "fake");
  const second = harness.startTurn(chats[1] ?? "", "fake");
  await harness.wait("session.ready", (message) => message.turnId === first);
  await harness.wait("session.ready", (message) => message.turnId === second);
  for (const [index, turnId] of [first, second].entries()) {
    await harness.wait(
      "turn.event",
      (message) =>
        message.turnId === turnId && message.event.type === "text.delta",
    );
    harness.send({
      v: 1,
      type: "turn.cancel",
      chatId: chats[index] ?? "",
      turnId,
    });
  }
  for (const turnId of [first, second]) {
    const ended = await harness.wait(
      "turn.ended",
      (message) => message.turnId === turnId,
    );
    assert.deepEqual(ended.result, {
      kind: "finished",
      stopReason: "cancelled",
    });
    assert.deepEqual(harness.events(turnId), [
      { type: "text.delta", delta: "Thinking" },
    ]);
  }
});

test("tool calls become steps with paths and sources", async () => {
  const harness = await RuntimeHarness.start({
    fake: { scenario: fakeScenarios.toolCalls },
  });
  const turnId = harness.startTurn(randomUUID(), "fake");
  await harness.wait("turn.ended", (message) => message.turnId === turnId);
  assert.deepEqual(harness.events(turnId), [
    {
      type: "step.started",
      stepId: "read-1",
      title: "Read Roadmap.md",
      kind: "read",
      paths: ["Roadmap.md"],
    },
    { type: "step.finished", stepId: "read-1", status: "completed" },
    {
      type: "step.started",
      stepId: "fetch-1",
      title: "Fetch https://example.com/report",
      kind: "fetch",
      paths: [],
    },
    { type: "source.found", url: "https://example.com/report" },
    { type: "step.finished", stepId: "fetch-1", status: "completed" },
    { type: "text.delta", delta: "The report says March." },
  ]);
});

test("an agent's own edit is attributed to its tool call by the watcher", async () => {
  const harness = await RuntimeHarness.start({
    fake: { scenario: fakeScenarios.streamedInput, directWrites: true },
  });
  const chatId = randomUUID();
  const turnId = harness.startTurn(chatId, "fake");
  await harness.wait("turn.ended", (message) => message.turnId === turnId);
  const changed = await harness.wait("file.changed");
  assert.deepEqual(changed.by, { chatId, turnId, editId: "edit-1" });
  assert.equal(changed.path, "Roadmap.md");
  assert.deepEqual(
    harness
      .ofTurn(turnId)
      .filter((message) => message.type === "edit.target")
      .map(({ path, find }) => ({ path, find })),
    [
      { path: "Roadmap.md", find: undefined },
      { path: "Roadmap.md", find: "Ship the editor." },
    ],
  );
  assert.deepEqual(harness.events(turnId).slice(0, 2), [
    {
      type: "step.started",
      stepId: "edit-1",
      title: "Edit",
      kind: "edit",
      paths: [],
    },
    {
      type: "step.updated",
      stepId: "edit-1",
      title: "Edit Roadmap.md",
      paths: ["Roadmap.md"],
    },
  ]);
});

test("a write through ACP waits for the server and fails when it is rejected", async () => {
  const harness = await RuntimeHarness.start({
    fake: { scenario: fakeScenarios.write },
  });
  harness.answer = (message) =>
    message.type === "file.changed" && message.by !== undefined
      ? {
          v: 1,
          type: "file.result",
          path: message.path,
          by: message.by,
          result: { kind: "rejected", reason: "A viewer's agent cannot edit" },
        }
      : null;
  const chatId = randomUUID();
  const turnId = harness.startTurn(chatId, "fake");
  const changed = await harness.wait("file.changed");
  assert.deepEqual(changed.by, { chatId, turnId, editId: "write-1" });
  assert.equal(
    await readFile(join(harness.folder, "Notes.md"), "utf8"),
    changed.content,
  );
  const ended = await harness.wait(
    "turn.ended",
    (message) => message.turnId === turnId,
  );
  assert.equal(ended.result.kind, "failed");
  await harness.runtime?.settled();
  assert.equal(
    harness.messages.filter((message) => message.type === "file.changed")
      .length,
    1,
  );
});

test("a permission is asked of the person unless the default allows it", async () => {
  const harness = await RuntimeHarness.start({
    fake: { scenario: fakeScenarios.permission, directWrites: true },
  });
  const turnId = harness.startTurn(randomUUID(), "fake");
  const asked = await harness.wait(
    "turn.event",
    (message) => message.event.type === "permission.asked",
  );
  assert.ok(asked.event.type === "permission.asked");
  assert.equal(asked.event.stepId, "edit-1");
  assert.deepEqual(
    asked.event.options.map((option) => option.kind),
    ["allow_once", "reject_once"],
  );
  harness.send({
    v: 1,
    type: "permission.answer",
    chatId: asked.chatId,
    turnId,
    requestId: asked.event.requestId,
    optionId: "allow",
  });
  const ended = await harness.wait(
    "turn.ended",
    (message) => message.turnId === turnId,
  );
  assert.deepEqual(ended.result, { kind: "finished", stopReason: "end_turn" });

  harness.send({
    v: 1,
    type: "runtime.configure",
    change: {
      kind: "permissions",
      permissionDefault: "allow-workspace-changes",
    },
  });
  await harness.wait(
    "runtime.status",
    (message) => message.status.permissionDefault === "allow-workspace-changes",
  );
  const quiet = harness.startTurn(randomUUID(), "fake");
  await harness.wait("turn.ended", (message) => message.turnId === quiet);
  assert.equal(
    harness
      .events(quiet)
      .some(
        (event) =>
          typeof event === "object" &&
          event !== null &&
          "type" in event &&
          event.type === "permission.asked",
      ),
    false,
  );
});

test("a failing agent fails the turn with its message", async () => {
  const harness = await RuntimeHarness.start({
    fake: { scenario: fakeScenarios.error },
  });
  const turnId = harness.startTurn(randomUUID(), "fake");
  const ended = await harness.wait(
    "turn.ended",
    (message) => message.turnId === turnId,
  );
  assert.ok(ended.result.kind === "failed");
  assert.match(ended.result.error, /The agent crashed/);
  const missing = harness.startTurn(randomUUID(), "codex");
  const failed = await harness.wait(
    "turn.ended",
    (message) => message.turnId === missing,
  );
  assert.deepEqual(failed.result, {
    kind: "failed",
    error: "codex is not available on this computer",
  });
});

test("the next turn of a chat resumes its session, also after a restart", async () => {
  const agents = { fake: { scenario: fakeScenarios.reply } };
  const harness = await RuntimeHarness.start(agents);
  const chatId = randomUUID();
  const first = harness.startTurn(chatId, "fake");
  const ready = await harness.wait(
    "session.ready",
    (message) => message.turnId === first,
  );
  assert.equal(ready.resumed, false);
  await harness.wait("turn.ended", (message) => message.turnId === first);
  const second = harness.startTurn(chatId, "fake", {
    resume: ready.sessionId,
  });
  const again = await harness.wait(
    "session.ready",
    (message) => message.turnId === second,
  );
  assert.deepEqual([again.sessionId, again.resumed], [ready.sessionId, true]);
  await harness.wait("turn.ended", (message) => message.turnId === second);
  await harness.restart(agents);
  const third = harness.startTurn(chatId, "fake", { resume: ready.sessionId });
  const loaded = await harness.wait(
    "session.ready",
    (message) => message.turnId === third,
  );
  assert.deepEqual([loaded.sessionId, loaded.resumed], [ready.sessionId, true]);
  await harness.wait("turn.ended", (message) => message.turnId === third);
  assert.deepEqual(harness.events(third), harness.events(first));
});

test("a long edit opens, streams the agent's text into the edit and closes", async () => {
  const harness = await RuntimeHarness.start({
    fake: {
      scenario: {
        steps: [
          { type: "permission", toolCallId: "gate-1", title: "Gate" },
          { type: "text", text: "## Q2\n\n" },
          { type: "text", text: "- Ship comments\n" },
          { type: "permission", toolCallId: "gate-2", title: "Gate" },
          { type: "text", text: "Added a Q2 section." },
        ],
      },
    },
  });
  harness.answer = (message) => {
    if (message.type === "edit.start") {
      return { ...message, type: "edit.opened", editId: message.editId };
    }
    if (message.type === "edit.end") {
      return {
        v: 1,
        type: "file.result",
        path: "Roadmap.md",
        by: { ...message, editId: message.editId },
        result: { kind: "applied", version: 3 },
      };
    }
    return null;
  };
  const chatId = randomUUID();
  const turnId = harness.startTurn(chatId, "fake");
  const allowGate = async (count: number): Promise<void> => {
    const requests = (): string[] =>
      harness
        .ofTurn(turnId)
        .flatMap((message) =>
          message.type === "turn.event" &&
          message.event.type === "permission.asked"
            ? [message.event.requestId]
            : [],
        );
    await harness.wait("turn.event", () => requests().length >= count);
    harness.send({
      v: 1,
      type: "permission.answer",
      chatId,
      turnId,
      requestId: requests()[count - 1] ?? "",
      optionId: "allow",
    });
  };
  await harness.wait("session.ready");
  const opened = await harness.runtime?.callTool(chatId, "edit_start", {
    ...roadmapEdit,
    mode: "after",
  });
  assert.deepEqual(opened, {
    isError: false,
    text: "Everything you write now goes into Roadmap.md until you call edit_end. Write only the content.",
  });
  const start = await harness.wait("edit.start");
  assert.deepEqual(
    { path: start.path, find: start.find, mode: start.mode },
    { ...roadmapEdit, mode: "after" },
  );
  await allowGate(1);
  await harness.wait(
    "edit.chunk",
    (message) => message.delta === "- Ship comments\n",
  );
  const closed = await harness.runtime?.callTool(chatId, "edit_end", {});
  assert.deepEqual(closed, { isError: false, text: "Applied to Roadmap.md." });
  await allowGate(2);
  await harness.wait("turn.ended", (message) => message.turnId === turnId);
  assert.deepEqual(
    harness
      .ofTurn(turnId)
      .flatMap((message) =>
        message.type === "edit.chunk"
          ? [`chunk ${message.delta}`]
          : message.type === "edit.end"
            ? [`end ${message.closedBy}`]
            : message.type === "turn.event" &&
                message.event.type === "text.delta"
              ? [`text ${message.event.delta}`]
              : [],
      ),
    [
      "chunk ## Q2\n\n",
      "chunk - Ship comments\n",
      "end edit_end",
      "text Added a Q2 section.",
    ],
  );
});
