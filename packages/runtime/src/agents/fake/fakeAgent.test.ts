import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { test } from "node:test";
import {
  methods,
  type RequestPermissionResponse,
} from "@agentclientprotocol/sdk";
import { releaseHold } from "./fakeWaits";
import type { Scenario } from "./scenario";
import { fakeScenarios } from "./scenarios";
import {
  editedRoadmap,
  originalRoadmap,
  promptOnce,
  text,
  updates,
  withAgent,
  workspace,
  type AgentOptions,
  type Message,
} from "./testing/fakeAgentHarness";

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

test("a hold lasts until it is released, or the turn is cancelled", async () => {
  const { cwd } = await workspace();
  const stateDir = join(cwd, "state");
  const scenario: Scenario = {
    steps: [
      { type: "text", text: "One" },
      { type: "hold", name: "half" },
      { type: "text", text: "Two" },
    ],
  };
  await withAgent(scenario, { stateDir }, async (agent, messages) => {
    const { sessionId } = await agent.request(methods.agent.session.new, {
      cwd,
      mcpServers: [],
    });
    const prompt = () =>
      agent.request(methods.agent.session.prompt, {
        sessionId,
        prompt: [{ type: "text", text: "Go" }],
      });
    const heard = async (count: number) => {
      while (messages.length < count) await sleep(5);
    };
    const cancelled = prompt();
    await heard(1);
    await agent.notify(methods.agent.session.cancel, { sessionId });
    assert.equal((await cancelled).stopReason, "cancelled");
    assert.deepEqual(messages, updates(sessionId, [text("One")]));
    const finished = prompt();
    await heard(2);
    await releaseHold(stateDir, "half");
    assert.equal((await finished).stopReason, "end_turn");
    assert.deepEqual(
      messages,
      updates(sessionId, [text("One"), text("One"), text("Two")]),
    );
  });
});
