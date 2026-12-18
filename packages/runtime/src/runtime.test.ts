import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { z } from "zod";
import { runtimeSettingsFileSchema } from "@conotes/protocol";
import type { FakeAgent } from "./agents/fake/fakeAgentCommand";
import { sessionRecordSchema } from "./agents/fake/scenario";
import { fakeScenarios } from "./agents/fake/scenarios";
import { RuntimeHarness, temporaryFolder } from "./testing/runtimeHarness";

const roadmapEdit = {
  path: "Roadmap.md",
  find: "Ship the editor.",
};

test("a server sees the computer's folder from the home folder, never the account's path", async () => {
  const home = await temporaryFolder("conotes-runtime-home-");
  const folder = join(home, "CoNotes", "Acme");
  await mkdir(folder, { recursive: true });
  const harness = new RuntimeHarness(
    folder,
    home,
    await temporaryFolder("conotes-runtime-state-"),
  );
  await harness.restart({ fake: { scenario: fakeScenarios.reply } });
  const hello = await harness.wait("runtime.hello");
  assert.equal(hello.status.folder, join("~", "CoNotes", "Acme"));
});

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
  assert.equal(hello.status.agentHandoffs, 10);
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
    change: { kind: "handoffs", agentHandoffs: 0 },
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
      message.status.agentHandoffs === 0 &&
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
  assert.equal(again.status().agentHandoffs, 0);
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

test("the slash commands an agent announces reach the server's status", async () => {
  const harness = await RuntimeHarness.start({
    fake: { scenario: fakeScenarios.reply },
  });
  const turnId = harness.startTurn(randomUUID(), "fake");
  await harness.wait("turn.ended", (message) => message.turnId === turnId);
  const status = await harness.wait("runtime.status", (message) =>
    message.status.agents.some((agent) => agent.commands !== undefined),
  );
  const fake = status.status.agents.find((agent) => agent.id === "fake");
  assert.deepEqual(fake?.commands, [
    { name: "review", description: "Review the open page for mistakes" },
    {
      name: "summarize",
      description: "Summarize a page in a few lines",
      hint: "what to focus on",
    },
  ]);
});

test("an agent's models and efforts reach the status before its first turn, and a turn runs with the ones picked", async () => {
  const harness = await RuntimeHarness.start({
    fake: {
      scenario: { steps: [{ type: "sayChoices" }] },
      reportsSignIn: true,
      choices: { models: ["small", "large"], efforts: ["low", "high"] },
    },
  });
  const status = await harness.wait("runtime.status", (message) =>
    message.status.agents.some((agent) => agent.models.length > 0),
  );
  const fake = status.status.agents.find((agent) => agent.id === "fake");
  assert.ok(fake);
  assert.deepEqual(
    fake.models.map((model) => model.id),
    ["small", "large"],
  );
  assert.equal(fake.defaultModel, "small");
  assert.deepEqual(
    fake.efforts.map((effort) => effort.id),
    ["low", "high"],
  );
  assert.equal(fake.defaultEffort, "low");
  const turnId = harness.startTurn(randomUUID(), "fake", {
    picks: { model: "large", effort: "high" },
  });
  await harness.wait("turn.ended", (message) => message.turnId === turnId);
  assert.deepEqual(harness.events(turnId), [
    { type: "text.delta", delta: "Model: large · effort: high" },
  ]);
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

test("a chat that switches to another agent and back keeps the first session's CoNotes tools", async () => {
  const show: FakeAgent = {
    scenario: {
      steps: [
        {
          type: "callTool",
          toolCallId: "show-1",
          server: "conotes",
          tool: "show",
          input: { path: "Roadmap.md" },
        },
      ],
    },
  };
  const harness = await RuntimeHarness.start({ a: show, b: show });
  const chatId = randomUUID();
  const shown = async (agent: string, resume?: string) => {
    const turnId = harness.startTurn(
      chatId,
      agent,
      resume === undefined ? {} : { resume },
    );
    const ready = await harness.wait(
      "session.ready",
      (message) => message.turnId === turnId,
    );
    await harness.wait("turn.ended", (message) => message.turnId === turnId);
    const shown = harness
      .ofTurn(turnId)
      .some(
        (message) =>
          message.type === "turn.event" && message.event.type === "page.shown",
      );
    return { ready, shown };
  };
  const first = await shown("a");
  assert.equal(first.shown, true);
  assert.equal((await shown("b")).shown, true);
  const back = await shown("a", first.ready.sessionId);
  assert.equal(back.ready.resumed, true);
  assert.equal(back.shown, true);
});

test("a deleted chat's CoNotes tools address is forgotten", async () => {
  const harness = await RuntimeHarness.start({
    fake: { scenario: fakeScenarios.reply },
  });
  const chatId = randomUUID();
  const turnId = harness.startTurn(chatId, "fake");
  const ready = await harness.wait("session.ready");
  await harness.wait("turn.ended", (message) => message.turnId === turnId);
  const record = sessionRecordSchema.parse(
    JSON.parse(
      await readFile(join(harness.stateDir, `${ready.sessionId}.json`), "utf8"),
    ),
  );
  const { url } = z.object({ url: z.url() }).parse(record.mcpServers[0]);
  const status = async () =>
    (await fetch(url, { method: "POST", body: "{}" })).status;
  assert.notEqual(await status(), 404);
  harness.send({ v: 1, type: "chat.deleted", chatId });
  assert.equal(await status(), 404);
});

async function runLongEdit(agent: FakeAgent): Promise<string> {
  const harness = await RuntimeHarness.start({ fake: agent });
  harness.answer = (message) => {
    if (message.type === "edit.start") {
      return { ...message, type: "edit.opened" };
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
  const turnId = harness.startTurn(randomUUID(), "fake");
  const ready = await harness.wait("session.ready");
  await harness.wait("turn.ended", (message) => message.turnId === turnId);
  const start = await harness.wait("edit.start");
  assert.deepEqual(
    { path: start.path, find: start.find, mode: start.mode },
    { ...roadmapEdit, mode: "after" },
  );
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
      "text Adding a Q2 section.",
      "chunk \n## Q2\n\n",
      "chunk - Ship comments\n",
      "chunk - Ship history\n",
      "end edit_end",
      "text Added a Q2 section.",
    ],
  );
  const record = await readFile(
    join(harness.stateDir, `${ready.sessionId}.json`),
    "utf8",
  );
  assert.match(
    record,
    /The edit is open. Write the content for Roadmap.md now as your visible reply text/,
  );
  assert.match(record, /Applied to Roadmap.md/);
  return record;
}

test("a long edit opens through the agent's tools, streams its text into the edit and closes", async () => {
  const record = await runLongEdit({ scenario: fakeScenarios.longEdit });
  assert.match(record, /"type":"http"/);
});

test("an agent that thinks the content instead of writing it is asked again and then writes it", async () => {
  const record = await runLongEdit({
    scenario: fakeScenarios.longEditAfterThinking,
  });
  assert.match(record, /Nothing has been written into Roadmap.md yet/);
});

test("an agent without MCP over HTTP gets the tools through a stdio bridge bound to its session", async () => {
  const record = sessionRecordSchema.parse(
    JSON.parse(
      await runLongEdit({
        scenario: fakeScenarios.longEdit,
        mcpOverHttp: false,
      }),
    ),
  );
  const server = z
    .strictObject({
      name: z.literal("conotes"),
      command: z.string(),
      args: z.array(z.string()),
      env: z.array(z.strictObject({ name: z.string(), value: z.url() })),
    })
    .parse(record.mcpServers[0]);
  assert.equal(record.mcpServers.length, 1);
  assert.equal(server.command, process.execPath);
  const client = new Client({ name: "conotes-test", version: "0.0.0" });
  await client.connect(
    new StdioClientTransport({
      command: server.command,
      args: server.args,
      env: Object.fromEntries(
        server.env.map((item) => [item.name, item.value]),
      ),
    }),
  );
  after(() => client.close());
  const { tools } = await client.listTools();
  assert.equal(tools.length, 14);
  const late = await client.callTool({ name: "edit_end", arguments: {} });
  assert.equal(late.isError, true);
  assert.match(JSON.stringify(late.content), /No turn is running/);
});

test("an agent installed while CoNotes runs is found on the next check, with how to install it until then", async () => {
  const harness = await RuntimeHarness.start({});
  const program = join(harness.stateDir, "claude");
  const install = {
    command: "npm install -g fake-claude",
    page: "https://example.com/install",
  };
  await harness.restart({
    claude: {
      scenario: fakeScenarios.reply,
      catalog: { name: "Claude Code", finds: program, install },
    },
  });
  const hello = await harness.wait("runtime.hello", (m) =>
    m.status.agents.some((agent) => agent.id === "claude"),
  );
  assert.deepEqual(hello.status.agents[0], {
    id: "claude",
    name: "Claude Code",
    state: "not-installed",
    message: `Install ${program} on this computer`,
    installable: false,
    custom: false,
    install,
    models: [],
    efforts: [],
  });
  await writeFile(program, "#!/bin/sh\n", { mode: 0o755 });
  const checking = harness.messages.length;
  harness.send({
    v: 1,
    type: "runtime.configure",
    change: { kind: "agents.check" },
  });
  await harness.wait(
    "runtime.status",
    (m) =>
      harness.messages.indexOf(m) >= checking &&
      m.status.agents[0]?.state === "ready",
  );
});

test("an agent's models are asked for only when someone wants them", async () => {
  const harness = await RuntimeHarness.start({
    picky: {
      scenario: fakeScenarios.reply,
      choices: { models: ["big", "small"], efforts: ["low"] },
    },
  });
  const hello = await harness.wait("runtime.hello");
  assert.deepEqual(hello.status.agents[0]?.models, []);
  harness.send({
    v: 1,
    type: "runtime.configure",
    change: { kind: "agent.options", agent: "picky" },
  });
  const asked = await harness.wait(
    "runtime.status",
    (m) => (m.status.agents[0]?.models.length ?? 0) > 0,
  );
  assert.deepEqual(
    asked.status.agents[0]?.models.map((model) => model.id),
    ["big", "small"],
  );
});
