import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { test } from "node:test";
import { methods, type McpServer } from "@agentclientprotocol/sdk";
import type { Scenario } from "./scenario";
import { fakeScenarios } from "./scenarios";
import {
  originalRoadmap,
  promptOnce,
  text,
  updateOf,
  updates,
  withAgent,
  workspace,
} from "./testing/fakeAgentHarness";
import {
  echoStdioServer,
  startMcpHttpServer,
  type ToolAnswer,
  type ToolCall,
} from "./testing/mcpTestServer";

const opening =
  "Everything you write now goes into Roadmap.md until edit_end. Write only the content.";

function toolCall(id: string, tool: string, input: unknown): unknown {
  return {
    sessionUpdate: "tool_call",
    toolCallId: id,
    title: `conotes: ${tool}`,
    kind: "other",
    status: "pending",
    name: `mcp__conotes__${tool}`,
    rawInput: input,
  };
}

function toolDone(id: string, result: string, status = "completed"): unknown {
  return {
    sessionUpdate: "tool_call_update",
    toolCallId: id,
    status,
    content: [{ type: "content", content: { type: "text", text: result } }],
  };
}

async function runWithServers(
  scenario: Scenario,
  servers: (calls: ToolCall[]) => Promise<McpServer[]>,
) {
  const { cwd, roadmap } = await workspace();
  const calls: ToolCall[] = [];
  const { result, messages } = await withAgent(scenario, {}, async (agent) =>
    promptOnce(agent, cwd, "Go", await servers(calls)),
  );
  return { ...result, messages, calls, roadmap };
}

async function runOverHttp(
  scenario: Scenario,
  answer: (call: ToolCall) => ToolAnswer,
) {
  const server = await startMcpHttpServer(answer);
  try {
    const run = await runWithServers(scenario, () =>
      Promise.resolve([server.declaration]),
    );
    return { ...run, calls: server.calls };
  } finally {
    await server.close();
  }
}

test("opens a long edit through the conotes MCP server and streams its content", async () => {
  const run = await runOverHttp(fakeScenarios.longEdit, (call) => ({
    text: call.name === "edit_start" ? opening : "Applied to Roadmap.md",
  }));
  const startInput = {
    path: "Roadmap.md",
    find: "Ship the editor.",
    mode: "after",
  };
  assert.deepEqual(run.calls, [
    {
      name: "edit_start",
      arguments: startInput,
      authorization: "Bearer session-1",
    },
    { name: "edit_end", arguments: {}, authorization: "Bearer session-1" },
  ]);
  assert.equal(run.stopReason, "end_turn");
  assert.deepEqual(
    run.messages,
    updates(run.sessionId, [
      text("Adding a Q2 section."),
      toolCall("edit-start-1", "edit_start", startInput),
      toolDone("edit-start-1", opening),
      text("\n## Q2\n\n"),
      text("- Ship comments\n"),
      text("- Ship history\n"),
      toolCall("edit-end-1", "edit_end", {}),
      toolDone("edit-end-1", "Applied to Roadmap.md"),
      text("Added a Q2 section."),
    ]),
  );
  assert.equal(await readFile(run.roadmap, "utf8"), originalRoadmap);
});

test("calls a stdio MCP server to stream and show an artifact", async () => {
  const run = await runWithServers(fakeScenarios.longEditArtifact, () =>
    Promise.resolve([echoStdioServer]),
  );
  const chart = { path: "Roadmap/chart.svg" };
  const results = run.messages.flatMap((message) => {
    const update = updateOf(message);
    return update.sessionUpdate === "tool_call_update" ? [update] : [];
  });
  assert.deepEqual(results, [
    toolDone("edit-start-1", `edit_start ${JSON.stringify(chart)}`),
    toolDone("edit-end-1", "edit_end {}"),
    toolDone("show-1", `show ${JSON.stringify(chart)}`),
  ]);
  assert.equal(run.stopReason, "end_turn");
});

test("reports a tool error from the server as a failed tool call", async () => {
  const run = await runOverHttp(fakeScenarios.conotesTools, (call) =>
    call.name === "ask"
      ? { text: "Q2" }
      : { text: "find matches nothing in Roadmap.md", isError: true },
  );
  assert.deepEqual(
    run.calls.map((call) => call.name),
    ["ask", "comment"],
  );
  const commentInput = {
    action: "open",
    path: "Roadmap.md",
    find: "Ship the editor.",
    body: "This date moved.",
  };
  assert.deepEqual(run.calls[1]?.arguments, commentInput);
  const updatesOnly = run.messages.slice(1, 4);
  assert.deepEqual(
    updatesOnly,
    updates(run.sessionId, [
      toolDone("ask-1", "Q2"),
      toolCall("comment-1", "comment", commentInput),
      toolDone("comment-1", "find matches nothing in Roadmap.md", "failed"),
    ]),
  );
});

test("fails the tool call when the session has no conotes server", async () => {
  const run = await runWithServers(fakeScenarios.longEdit, () =>
    Promise.resolve([]),
  );
  assert.deepEqual(
    run.messages[2],
    updates(run.sessionId, [
      toolDone("edit-start-1", "No MCP server named conotes", "failed"),
    ])[0],
  );
});

test("reports reads and fetches as tool calls", async () => {
  const run = await runWithServers(fakeScenarios.toolCalls, () =>
    Promise.resolve([]),
  );
  const kinds = run.messages.map((message) => {
    const update = updateOf(message);
    return [update.sessionUpdate, update.kind ?? update.status];
  });
  assert.deepEqual(kinds, [
    ["tool_call", "read"],
    ["tool_call_update", "completed"],
    ["tool_call", "fetch"],
    ["tool_call_update", "completed"],
    ["agent_message_chunk", undefined],
  ]);
});

test("fails the prompt with the scenario's error", async () => {
  const { cwd } = await workspace();
  const { result, messages } = await withAgent(
    fakeScenarios.error,
    {},
    async (agent) => {
      const { sessionId } = await agent.request(methods.agent.session.new, {
        cwd,
        mcpServers: [],
      });
      const prompt = agent.request(methods.agent.session.prompt, {
        sessionId,
        prompt: [{ type: "text", text: "Go" }],
      });
      await assert.rejects(prompt, /The agent crashed/);
      return sessionId;
    },
  );
  assert.deepEqual(messages, updates(result, [text("Starting.")]));
});

test("stops a slow reply with cancelled when the turn is cancelled", async () => {
  const { cwd } = await workspace();
  const { result, messages } = await withAgent(
    fakeScenarios.slow,
    {},
    async (agent, seen) => {
      const { sessionId } = await agent.request(methods.agent.session.new, {
        cwd,
        mcpServers: [],
      });
      const prompt = agent.request(methods.agent.session.prompt, {
        sessionId,
        prompt: [{ type: "text", text: "Go" }],
      });
      while (seen.length === 0) await sleep(10);
      await agent.notify(methods.agent.session.cancel, { sessionId });
      return { sessionId, ...(await prompt) };
    },
  );
  assert.equal(result.stopReason, "cancelled");
  assert.deepEqual(messages, updates(result.sessionId, [text("Thinking")]));
});
