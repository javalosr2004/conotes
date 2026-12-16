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
import { ConotesMcp } from "../../tools/conotesMcp";
import type { ToolResult } from "../../tools/conotesTools";

interface ToolCall {
  name: string;
  arguments: unknown;
}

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

async function runWithServers(scenario: Scenario, servers: McpServer[]) {
  const { cwd, roadmap } = await workspace();
  const { result, messages } = await withAgent(scenario, {}, (agent) =>
    promptOnce(agent, cwd, "Go", servers),
  );
  return { ...result, messages, roadmap };
}

async function runWithTools(
  scenario: Scenario,
  answer: (call: ToolCall) => Partial<ToolResult> & { text: string },
) {
  const calls: ToolCall[] = [];
  const tools = await ConotesMcp.start((_chatId, name, input) => {
    const call = { name, arguments: input };
    calls.push(call);
    return Promise.resolve({ isError: false, ...answer(call) });
  });
  try {
    const run = await runWithServers(scenario, [
      tools.serverFor({ chatId: "chat-1", agent: "fake" }),
    ]);
    return { ...run, calls };
  } finally {
    await tools.close();
  }
}

test("opens a long edit through the conotes MCP server and streams its content", async () => {
  const run = await runWithTools(fakeScenarios.longEdit, (call) => ({
    text: call.name === "edit_start" ? opening : "Applied to Roadmap.md",
  }));
  const startInput = {
    path: "Roadmap.md",
    find: "Ship the editor.",
    mode: "after",
  };
  assert.deepEqual(run.calls, [
    { name: "edit_start", arguments: startInput },
    { name: "edit_end", arguments: {} },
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

test("streams an artifact and shows it through the conotes tools", async () => {
  const run = await runWithTools(fakeScenarios.longEditArtifact, (call) => ({
    text: `${call.name} ${JSON.stringify(call.arguments)}`,
  }));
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
  const run = await runWithTools(fakeScenarios.conotesTools, (call) =>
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
  const run = await runWithServers(fakeScenarios.longEdit, []);
  assert.deepEqual(
    run.messages[2],
    updates(run.sessionId, [
      toolDone("edit-start-1", "No MCP server named conotes", "failed"),
    ])[0],
  );
});

test("reports reads and fetches as tool calls", async () => {
  const run = await runWithServers(fakeScenarios.toolCalls, []);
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
