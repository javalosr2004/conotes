import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import { test } from "node:test";
import {
  client,
  methods,
  ndJsonStream,
  PROTOCOL_VERSION,
  type ClientContext,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
} from "@agentclientprotocol/sdk";
import { fakeAgentCommand } from "./fakeAgentCommand";
import type { Scenario } from "./scenario";
import { fakeScenarios, fakeWorkspaceFiles } from "./scenarios";

interface Message {
  method: string;
  params: unknown;
}

interface AgentOptions {
  fs?: boolean;
  stateDir?: string;
  answer?: (
    request: RequestPermissionRequest,
    agent: ClientContext,
  ) => Promise<RequestPermissionResponse>;
}

interface Workspace {
  cwd: string;
  roadmap: string;
}

const originalRoadmap = fakeWorkspaceFiles["Roadmap.md"];
const editedRoadmap = originalRoadmap.replace(
  "Ship the editor.",
  "Ship the editor and the chat.",
);

async function workspace(): Promise<Workspace> {
  const cwd = await mkdtemp(join(tmpdir(), "conotes-fake-agent-"));
  const roadmap = join(cwd, "Roadmap.md");
  await writeFile(roadmap, originalRoadmap);
  return { cwd, roadmap };
}

async function withAgent<T>(
  scenario: Scenario,
  options: AgentOptions,
  op: (agent: ClientContext, messages: Message[]) => Promise<T>,
): Promise<{ result: T; messages: Message[]; files: Map<string, string> }> {
  const { command, args, env } = fakeAgentCommand(scenario, options.stateDir);
  const child = spawn(command, args, {
    env: { ...process.env, ...env },
    stdio: ["pipe", "pipe", "inherit"],
  });
  const exited = once(child, "exit");
  const messages: Message[] = [];
  const files = new Map<string, string>();
  const app = client({ name: "fake-agent-test" })
    .onNotification(methods.client.session.update, ({ params }) => {
      messages.push({ method: methods.client.session.update, params });
    })
    .onRequest(
      methods.client.session.requestPermission,
      async ({ params, agent }) => {
        messages.push({
          method: methods.client.session.requestPermission,
          params,
        });
        assert.ok(options.answer, "unexpected permission request");
        return options.answer(params, agent);
      },
    )
    .onRequest(methods.client.fs.readTextFile, async ({ params }) => {
      messages.push({ method: methods.client.fs.readTextFile, params });
      return {
        content:
          files.get(params.path) ?? (await readFile(params.path, "utf8")),
      };
    })
    .onRequest(methods.client.fs.writeTextFile, ({ params }) => {
      messages.push({ method: methods.client.fs.writeTextFile, params });
      files.set(params.path, params.content);
      return {};
    });
  const result = await app.connectWith(
    ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout)),
    async (agent) => {
      const fs = options.fs === true;
      const initialized = await agent.request(methods.agent.initialize, {
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: { fs: { readTextFile: fs, writeTextFile: fs } },
      });
      assert.equal(initialized.agentCapabilities?.loadSession, true);
      return op(agent, messages);
    },
  );
  child.stdin.end();
  await exited;
  return { result, messages, files };
}

async function promptOnce(
  agent: ClientContext,
  cwd: string,
  text = "Go",
): Promise<{ sessionId: string; stopReason: string }> {
  const { sessionId } = await agent.request(methods.agent.session.new, {
    cwd,
    mcpServers: [],
  });
  const { stopReason } = await agent.request(methods.agent.session.prompt, {
    sessionId,
    prompt: [{ type: "text", text }],
  });
  return { sessionId, stopReason };
}

function updates(sessionId: string, list: unknown[]): Message[] {
  return list.map((update) => ({
    method: "session/update",
    params: { sessionId, update },
  }));
}

function text(value: string): unknown {
  return {
    sessionUpdate: "agent_message_chunk",
    content: { type: "text", text: value },
  };
}

function editDiff(path: string): unknown {
  return {
    type: "diff",
    path,
    oldText: "Ship the editor.",
    newText: "Ship the editor and the chat.",
  };
}

const editInput = {
  file_path: "Roadmap.md",
  old_string: "Ship the editor.",
  new_string: "Ship the editor and the chat.",
};

const allow = (): Promise<RequestPermissionResponse> =>
  Promise.resolve({ outcome: { outcome: "selected", optionId: "allow" } });

test("streams a reply in several chunks", async () => {
  const { cwd } = await workspace();
  const { result, messages } = await withAgent(
    fakeScenarios.reply,
    {},
    (agent) => promptOnce(agent, cwd),
  );
  assert.equal(result.stopReason, "end_turn");
  assert.deepEqual(
    messages,
    updates(result.sessionId, [
      text("Here is "),
      text("a streamed "),
      text("reply."),
    ]),
  );
});

test("edits a file on disk and reports the diff", async () => {
  const { cwd, roadmap } = await workspace();
  const { result, messages } = await withAgent(
    fakeScenarios.edit,
    {},
    (agent) => promptOnce(agent, cwd),
  );
  assert.equal(result.stopReason, "end_turn");
  assert.deepEqual(
    messages,
    updates(result.sessionId, [
      text("Updating the roadmap."),
      {
        sessionUpdate: "tool_call",
        toolCallId: "edit-1",
        title: "Edit Roadmap.md",
        kind: "edit",
        status: "pending",
        name: "Edit",
        content: [editDiff(roadmap)],
        locations: [{ path: roadmap }],
        rawInput: editInput,
      },
      {
        sessionUpdate: "tool_call_update",
        toolCallId: "edit-1",
        status: "completed",
        content: [editDiff(roadmap)],
      },
      text("Done."),
    ]),
  );
  assert.equal(await readFile(roadmap, "utf8"), editedRoadmap);
});

test("sends partial rawInput while the tool input streams", async () => {
  const { cwd, roadmap } = await workspace();
  const { result, messages } = await withAgent(
    fakeScenarios.streamedInput,
    {},
    (agent) => promptOnce(agent, cwd),
  );
  assert.deepEqual(
    messages,
    updates(result.sessionId, [
      {
        sessionUpdate: "tool_call",
        toolCallId: "edit-1",
        title: "Edit",
        kind: "edit",
        status: "pending",
        name: "Edit",
        content: [],
        rawInput: {},
      },
      {
        sessionUpdate: "tool_call_update",
        toolCallId: "edit-1",
        title: "Edit Roadmap.md",
        locations: [{ path: roadmap }],
        rawInput: { file_path: "Roadmap.md" },
      },
      {
        sessionUpdate: "tool_call_update",
        toolCallId: "edit-1",
        rawInput: { file_path: "Roadmap.md", old_string: "Ship the editor." },
      },
      {
        sessionUpdate: "tool_call_update",
        toolCallId: "edit-1",
        content: [editDiff(roadmap)],
        rawInput: editInput,
      },
      {
        sessionUpdate: "tool_call_update",
        toolCallId: "edit-1",
        status: "completed",
        content: [editDiff(roadmap)],
      },
    ]),
  );
  assert.equal(await readFile(roadmap, "utf8"), editedRoadmap);
});

function permissionMessages(sessionId: string, roadmap: string): Message[] {
  return [
    ...updates(sessionId, [
      {
        sessionUpdate: "tool_call",
        toolCallId: "edit-1",
        title: "Edit Roadmap.md",
        kind: "edit",
        status: "pending",
        name: "Edit",
        content: [editDiff(roadmap)],
        rawInput: editInput,
      },
    ]),
    {
      method: "session/request_permission",
      params: {
        sessionId,
        toolCall: { toolCallId: "edit-1", title: "Edit Roadmap.md" },
        options: [
          { optionId: "allow", name: "Allow", kind: "allow_once" },
          { optionId: "reject", name: "Reject", kind: "reject_once" },
        ],
      },
    },
  ];
}

type Answer = NonNullable<AgentOptions["answer"]>;

async function runPermission(answer: (roadmap: string) => Answer) {
  const { cwd, roadmap } = await workspace();
  const { result, messages } = await withAgent(
    fakeScenarios.permission,
    { answer: answer(roadmap) },
    (agent) => promptOnce(agent, cwd),
  );
  return {
    ...result,
    messages,
    asked: permissionMessages(result.sessionId, roadmap),
    roadmapText: () => readFile(roadmap, "utf8"),
  };
}

function toolStatus(status: string): unknown {
  return { sessionUpdate: "tool_call_update", toolCallId: "edit-1", status };
}

test("waits for the permission answer before editing", async () => {
  const run = await runPermission((roadmap) => async () => {
    await sleep(100);
    assert.equal(await readFile(roadmap, "utf8"), originalRoadmap);
    return allow();
  });
  assert.equal(run.stopReason, "end_turn");
  assert.deepEqual(run.messages, [
    ...run.asked,
    ...updates(run.sessionId, [toolStatus("completed"), text("Done.")]),
  ]);
  assert.equal(await run.roadmapText(), editedRoadmap);
});

test("fails the tool call and ends the turn when permission is rejected", async () => {
  const run = await runPermission(
    () => () =>
      Promise.resolve({ outcome: { outcome: "selected", optionId: "reject" } }),
  );
  assert.equal(run.stopReason, "end_turn");
  assert.deepEqual(run.messages, [
    ...run.asked,
    ...updates(run.sessionId, [toolStatus("failed")]),
  ]);
  assert.equal(await run.roadmapText(), originalRoadmap);
});

test("stops with cancelled when the turn is cancelled during a permission prompt", async () => {
  const run = await runPermission(() => async (request, agent) => {
    await agent.notify(methods.agent.session.cancel, {
      sessionId: request.sessionId,
    });
    return { outcome: { outcome: "cancelled" } };
  });
  assert.equal(run.stopReason, "cancelled");
  assert.deepEqual(run.messages, run.asked);
  assert.equal(await run.roadmapText(), originalRoadmap);
});

test("streams a long edit between edit_start and edit_end", async () => {
  const { cwd } = await workspace();
  const { result, messages } = await withAgent(
    fakeScenarios.longEdit,
    {},
    (agent) => promptOnce(agent, cwd),
  );
  assert.deepEqual(
    messages,
    updates(result.sessionId, [
      {
        sessionUpdate: "tool_call",
        toolCallId: "edit-start-1",
        title: "conotes: edit_start",
        kind: "other",
        status: "pending",
        name: "mcp__conotes__edit_start",
        rawInput: {
          path: "Roadmap.md",
          find: "Ship the editor.",
          mode: "after",
        },
      },
      {
        sessionUpdate: "tool_call_update",
        toolCallId: "edit-start-1",
        status: "completed",
        content: [
          {
            type: "content",
            content: {
              type: "text",
              text: "Everything you write now goes into Roadmap.md until edit_end. Write only the content.",
            },
          },
        ],
      },
      text("\n## Q2\n\n"),
      text("- Ship comments\n"),
      text("- Ship history\n"),
      {
        sessionUpdate: "tool_call",
        toolCallId: "edit-end-1",
        title: "conotes: edit_end",
        kind: "other",
        status: "pending",
        name: "mcp__conotes__edit_end",
        rawInput: {},
      },
      {
        sessionUpdate: "tool_call_update",
        toolCallId: "edit-end-1",
        status: "completed",
      },
      text("Added a Q2 section."),
    ]),
  );
});

test("reads and writes through the client when it advertises fs", async () => {
  const { cwd, roadmap } = await workspace();
  const { result, messages, files } = await withAgent(
    fakeScenarios.edit,
    { fs: true },
    (agent) => promptOnce(agent, cwd),
  );
  const fsMessages = messages.filter(
    (message) => message.method !== "session/update",
  );
  assert.deepEqual(fsMessages, [
    {
      method: "fs/read_text_file",
      params: { sessionId: result.sessionId, path: roadmap },
    },
    {
      method: "fs/write_text_file",
      params: {
        sessionId: result.sessionId,
        path: roadmap,
        content: editedRoadmap,
      },
    },
  ]);
  assert.deepEqual(
    messages.map((message) => message.method),
    [
      "session/update",
      "session/update",
      "fs/read_text_file",
      "fs/write_text_file",
      "session/update",
      "session/update",
    ],
  );
  assert.equal(files.get(roadmap), editedRoadmap);
  assert.equal(await readFile(roadmap, "utf8"), originalRoadmap);
});

test("creates a file through the client when it advertises fs", async () => {
  const { cwd } = await workspace();
  const notes = join(cwd, "Notes.md");
  const { messages, files } = await withAgent(
    fakeScenarios.write,
    { fs: true },
    (agent) => promptOnce(agent, cwd),
  );
  assert.deepEqual(
    messages.map((message) => message.method),
    [
      "session/update",
      "fs/write_text_file",
      "session/update",
      "session/update",
    ],
  );
  assert.equal(files.get(notes), "# Notes\n\nWritten by the agent.\n");
});

test("replays a session's history on session/load in a new process", async () => {
  const { cwd } = await workspace();
  const stateDir = join(cwd, ".fake-agent-state");
  const first = await withAgent(fakeScenarios.reply, { stateDir }, (agent) =>
    promptOnce(agent, cwd, "Hello"),
  );
  const second = await withAgent(
    fakeScenarios.reply,
    { stateDir },
    async (agent, messages) => {
      const loaded = await agent.request(methods.agent.session.load, {
        sessionId: first.result.sessionId,
        cwd,
        mcpServers: [],
      });
      const replayed = messages.length;
      const { stopReason } = await agent.request(methods.agent.session.prompt, {
        sessionId: first.result.sessionId,
        prompt: [{ type: "text", text: "Again" }],
      });
      return { loaded, replayed, stopReason };
    },
  );
  assert.deepEqual(second.result.loaded, {});
  assert.equal(second.result.stopReason, "end_turn");
  assert.deepEqual(second.messages.slice(0, second.result.replayed), [
    ...updates(first.result.sessionId, [
      {
        sessionUpdate: "user_message_chunk",
        content: { type: "text", text: "Hello" },
      },
    ]),
    ...first.messages,
  ]);
});

test("rejects session/load for an unknown session", async () => {
  const { cwd } = await workspace();
  await withAgent(fakeScenarios.reply, {}, async (agent) => {
    await assert.rejects(
      agent.request(methods.agent.session.load, {
        sessionId: "00000000-0000-0000-0000-000000000000",
        cwd,
        mcpServers: [],
      }),
    );
  });
});

test("runs a scenario the caller defines", async () => {
  const { cwd } = await workspace();
  const scenario: Scenario = {
    steps: [
      { type: "text", text: "One" },
      { type: "pause", ms: 20 },
      { type: "writeFile", path: "Plan.md", content: "Plan\n" },
      { type: "text", text: "Two" },
    ],
  };
  const { result, messages } = await withAgent(scenario, {}, (agent) =>
    promptOnce(agent, cwd),
  );
  assert.deepEqual(
    messages,
    updates(result.sessionId, [text("One"), text("Two")]),
  );
  assert.equal(await readFile(join(cwd, "Plan.md"), "utf8"), "Plan\n");
});
