import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { z } from "zod";
import type { Scenario } from "../agents/fake/scenario";
import { RuntimeHarness } from "../testing/runtimeHarness";

function gate(id: string): Scenario["steps"][number] {
  return { type: "permission", toolCallId: id, title: "Gate" };
}

async function gatedTurn(steps: Scenario["steps"]) {
  const harness = await RuntimeHarness.start({ fake: { scenario: { steps } } });
  const chatId = randomUUID();
  const turnId = harness.startTurn(chatId, "fake");
  const requests = (): string[] =>
    harness
      .ofTurn(turnId)
      .flatMap((message) =>
        message.type === "turn.event" &&
        message.event.type === "permission.asked"
          ? [message.event.requestId]
          : [],
      );
  const reached = async (count: number): Promise<void> => {
    await harness.wait("turn.event", () => requests().length >= count);
  };
  const passGate = async (count: number): Promise<void> => {
    await reached(count);
    harness.send({
      v: 1,
      type: "permission.answer",
      chatId,
      turnId,
      requestId: requests()[count - 1] ?? "",
      optionId: "allow",
    });
  };
  const call = async (name: string, input: unknown) => {
    const result = await harness.runtime?.callTool(chatId, name, input);
    if (result === undefined) throw new Error("No runtime");
    return result;
  };
  await harness.wait("session.ready");
  return { harness, chatId, turnId, reached, passGate, call };
}

function trail(harness: RuntimeHarness, turnId: string): string[] {
  return harness.ofTurn(turnId).flatMap((message) => {
    if (message.type === "edit.start") return [`start ${message.path}`];
    if (message.type === "edit.chunk") return [`chunk ${message.delta}`];
    if (message.type === "edit.end") return [`end ${message.closedBy}`];
    if (message.type === "turn.ended") return ["ended"];
    if (message.type !== "turn.event") return [];
    if (message.event.type === "text.delta") {
      return [`text ${message.event.delta}`];
    }
    return message.event.type === "step.started"
      ? [`step ${message.event.stepId}`]
      : [];
  });
}

function conotesCall(
  id: string,
  tool: string,
  input: Record<string, unknown>,
): Scenario["steps"][number] {
  return { type: "callTool", toolCallId: id, server: "conotes", tool, input };
}

function notice(id: string, tool: string): Scenario["steps"][number] {
  return {
    type: "toolCall",
    toolCallId: id,
    title: `conotes: ${tool}`,
    kind: "other",
    name: `mcp__conotes__${tool}`,
  };
}

async function fakeSession(harness: RuntimeHarness, sessionId: string) {
  const record = z
    .object({
      history: z.array(z.looseObject({ type: z.string() })),
      mcpServers: z.array(z.object({ url: z.url() })),
    })
    .parse(
      JSON.parse(
        await readFile(join(harness.stateDir, `${sessionId}.json`), "utf8"),
      ),
    );
  const results = record.history.flatMap((step) =>
    step.type === "toolCallUpdate" && Array.isArray(step.content)
      ? [JSON.stringify(step.content)]
      : [],
  );
  return { url: record.mcpServers[0]?.url ?? "", results };
}

test("a forgotten edit_end is closed by the next tool call and by the end of the turn", async () => {
  const harness = await RuntimeHarness.start({
    fake: {
      scenario: {
        steps: [
          conotesCall("start-1", "edit_start", { path: "Roadmap.md" }),
          { type: "text", text: "One" },
          {
            type: "toolCall",
            toolCallId: "read-1",
            title: "Read Roadmap.md",
            kind: "read",
          },
          { type: "text", text: "Back in chat" },
          conotesCall("start-2", "edit_start", { path: "Notes.md" }),
          { type: "text", text: "Two" },
        ],
      },
    },
  });
  harness.answer = (message) =>
    message.type === "edit.start" ? { ...message, type: "edit.opened" } : null;
  const turnId = harness.startTurn(randomUUID(), "fake");
  await harness.wait("turn.ended");
  assert.deepEqual(trail(harness, turnId), [
    "start Roadmap.md",
    "chunk One",
    "end tool",
    "step read-1",
    "text Back in chat",
    "start Notes.md",
    "chunk Two",
    "end turn_end",
    "ended",
  ]);
});

async function delayedTurn(steps: Scenario["steps"]): Promise<string[]> {
  const harness = await RuntimeHarness.start({
    fake: { scenario: { steps, updateDelayMs: 300 } },
  });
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
  await harness.wait("turn.ended");
  return trail(harness, turnId);
}

test("an edit_end that overtakes the last chunks still closes after them", async () => {
  assert.deepEqual(
    await delayedTurn([
      conotesCall("start-1", "edit_start", { path: "Roadmap.md" }),
      { type: "text", text: "One" },
      { type: "text", text: "Two" },
      conotesCall("end-1", "edit_end", {}),
      { type: "text", text: "Done" },
    ]),
    [
      "start Roadmap.md",
      "chunk One",
      "chunk Two",
      "end edit_end",
      "text Done",
      "ended",
    ],
  );
});

test("an edit_start that overtakes the narration before it opens after it", async () => {
  assert.deepEqual(
    await delayedTurn([
      { type: "text", text: "Adding a section." },
      conotesCall("start-1", "edit_start", { path: "Roadmap.md" }),
      { type: "text", text: "Body" },
    ]),
    [
      "text Adding a section.",
      "start Roadmap.md",
      "chunk Body",
      "end turn_end",
      "ended",
    ],
  );
});

test("a session's tools are refused once its turn has ended", async () => {
  const harness = await RuntimeHarness.start({
    fake: {
      scenario: {
        steps: [conotesCall("show-1", "show", { path: "Roadmap.md" })],
      },
    },
  });
  const chatId = randomUUID();
  harness.startTurn(chatId, "fake");
  const ready = await harness.wait("session.ready");
  await harness.wait("turn.ended");
  const session = await fakeSession(harness, ready.sessionId);
  assert.match(session.results.join(), /Showing Roadmap.md/);
  const client = new Client({ name: "late", version: "0.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(session.url)));
  const late = await client.callTool({
    name: "show",
    arguments: { path: "Roadmap.md" },
  });
  await client.close();
  assert.equal(late.isError, true);
  assert.match(JSON.stringify(late.content), /No turn is running in this chat/);
  assert.equal(
    harness
      .events(ready.turnId)
      .filter(
        (event) =>
          typeof event === "object" &&
          event !== null &&
          "type" in event &&
          event.type === "page.shown",
      ).length,
    1,
  );
});

test("a refused edit_start and an edit_end with no open edit return errors", async () => {
  const { harness, passGate, call } = await gatedTurn([
    notice("start-1", "edit_start"),
    notice("end-1", "edit_end"),
    gate("gate-1"),
  ]);
  harness.answer = (message) =>
    message.type === "edit.start"
      ? {
          ...message,
          type: "edit.refused",
          error: "find matches nothing in Roadmap.md",
        }
      : null;
  assert.deepEqual(
    await call("edit_start", { path: "Roadmap.md", find: "Nope" }),
    { isError: true, text: "find matches nothing in Roadmap.md" },
  );
  assert.deepEqual(await call("edit_end", {}), {
    isError: true,
    text: "No edit is open. Call edit_start first.",
  });
  assert.deepEqual(await call("edit_start", { path: "../outside.md" }), {
    isError: true,
    text: "../outside.md is outside the workspace",
  });
  assert.equal((await call("edit_start", { find: "x" })).isError, true);
  assert.deepEqual(await call("nope", {}), {
    isError: true,
    text: "CoNotes has no tool named nope.",
  });
  await passGate(1);
  await harness.wait("turn.ended");
});

function opensAndApplies(harness: RuntimeHarness): void {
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
}

const thinking: Scenario["steps"][number] = {
  type: "thought",
  text: "Q2 ships comments, agents and sharing.",
};

test("the edit_start result asks for the content as visible reply text", async () => {
  const { harness, passGate, call } = await gatedTurn([
    notice("start-1", "edit_start"),
    gate("gate-1"),
  ]);
  opensAndApplies(harness);
  const opened = await call("edit_start", { path: "Roadmap.md" });
  assert.equal(opened.isError, false);
  assert.match(opened.text, /visible reply text, not in thinking/);
  assert.match(opened.text, /then call edit_end/);
  await passGate(1);
  await harness.wait("turn.ended");
});

test("an edit_end with nothing written keeps the edit open and asks for the content", async () => {
  const { harness, turnId, reached, passGate, call } = await gatedTurn([
    notice("start-1", "edit_start"),
    gate("gate-1"),
    thinking,
    notice("end-1", "edit_end"),
    gate("gate-2"),
    { type: "text", text: "## Q2\n\nShip comments.\n" },
    notice("end-2", "edit_end"),
    gate("gate-3"),
  ]);
  opensAndApplies(harness);
  await reached(1);
  assert.equal(
    (await call("edit_start", { path: "Roadmap.md" })).isError,
    false,
  );
  await passGate(1);
  const empty = await call("edit_end", {});
  assert.equal(empty.isError, true);
  assert.match(empty.text, /Nothing has been written into Roadmap.md/);
  assert.match(empty.text, /visible reply text, not in thinking/);
  assert.match(empty.text, /call edit_end again/);
  await passGate(2);
  assert.deepEqual(await call("edit_end", {}), {
    isError: false,
    text: "Applied to Roadmap.md.",
  });
  await passGate(3);
  await harness.wait("turn.ended");
  assert.deepEqual(trail(harness, turnId), [
    "start Roadmap.md",
    "chunk ## Q2\n\nShip comments.\n",
    "end edit_end",
    "ended",
  ]);
});

test("a second edit_end with nothing written closes the edit and says nothing was applied", async () => {
  const { harness, turnId, reached, passGate, call } = await gatedTurn([
    notice("start-1", "edit_start"),
    gate("gate-1"),
    thinking,
    notice("end-1", "edit_end"),
    gate("gate-2"),
    { type: "text", text: "\n\n" },
    notice("end-2", "edit_end"),
    gate("gate-3"),
  ]);
  harness.answer = (message) =>
    message.type === "edit.start" ? { ...message, type: "edit.opened" } : null;
  await reached(1);
  await call("edit_start", { path: "Roadmap.md" });
  await passGate(1);
  assert.equal((await call("edit_end", {})).isError, true);
  await passGate(2);
  const closed = await call("edit_end", {});
  assert.equal(closed.isError, true);
  assert.match(closed.text, /Nothing was written, so Roadmap.md is unchanged/);
  assert.match(closed.text, /The edit is closed/);
  await passGate(3);
  await harness.wait("turn.ended");
  assert.deepEqual(trail(harness, turnId), [
    "start Roadmap.md",
    "chunk \n\n",
    "end edit_end",
    "ended",
  ]);
});

test("an edit another tool closes with nothing written is reported in the next tool result", async () => {
  const { harness, reached, passGate, call } = await gatedTurn([
    notice("start-1", "edit_start"),
    gate("gate-1"),
    thinking,
    { type: "toolCall", toolCallId: "read-1", title: "Read", kind: "read" },
    gate("gate-2"),
  ]);
  harness.answer = (message) =>
    message.type === "edit.start" ? { ...message, type: "edit.opened" } : null;
  await reached(1);
  await call("edit_start", { path: "Roadmap.md" });
  await passGate(1);
  await reached(2);
  const shown = await call("show", { path: "Roadmap.md" });
  assert.match(
    shown.text,
    /^Your edit of Roadmap.md closed with nothing written, so Roadmap.md is unchanged/,
  );
  assert.match(shown.text, /Showing Roadmap.md.$/);
  await passGate(2);
  await harness.wait("turn.ended");
});

test("a tool call reported while edit_end is on its way leaves the edit open", async () => {
  const { harness, turnId, reached, passGate, call } = await gatedTurn([
    notice("start-1", "edit_start"),
    gate("gate-1"),
    { type: "text", text: "Body" },
    notice("end-1", "edit_end"),
    {
      type: "toolCall",
      toolCallId: "review-1",
      title: "Guardian Review",
      kind: "think",
    },
    gate("gate-2"),
  ]);
  opensAndApplies(harness);
  await reached(1);
  await call("edit_start", { path: "Roadmap.md" });
  await passGate(1);
  await reached(2);
  assert.deepEqual(await call("edit_end", {}), {
    isError: false,
    text: "Applied to Roadmap.md.",
  });
  await passGate(2);
  await harness.wait("turn.ended");
  assert.deepEqual(trail(harness, turnId), [
    "start Roadmap.md",
    "chunk Body",
    "step review-1",
    "end edit_end",
    "ended",
  ]);
});

test("ask waits for the answer, comment for the server and show returns at once", async () => {
  const { harness, chatId, turnId, passGate, call } = await gatedTurn([
    gate("gate-1"),
  ]);
  harness.answer = (message) => {
    if (message.type === "tool.call") {
      const { name, input, ...address } = message;
      return input.action === "open"
        ? {
            ...address,
            type: "tool.result",
            text: `Done. The thread is 7e8f9a0b-1c2d-4e3f-a4b5-c6d7e8f9a0b1.`,
            isError: false,
          }
        : {
            ...address,
            type: "tool.result",
            text: `${name}: that thread does not exist`,
            isError: true,
          };
    }
    if (
      message.type === "turn.event" &&
      message.event.type === "question.asked"
    ) {
      return {
        v: 1,
        type: "question.answer",
        chatId,
        turnId,
        questionId: message.event.questionId,
        answer: "Q2",
      };
    }
    return null;
  };
  assert.deepEqual(
    await call("ask", { question: "Which quarter?", choices: ["Q1", "Q2"] }),
    { isError: false, text: "Q2" },
  );
  assert.deepEqual(
    await call("comment", {
      action: "open",
      path: join(harness.folder, "Roadmap.md"),
      find: "Ship the editor.",
      body: "This date moved.",
    }),
    {
      isError: false,
      text: "Done. The thread is 7e8f9a0b-1c2d-4e3f-a4b5-c6d7e8f9a0b1.",
    },
  );
  assert.deepEqual(
    await call("comment", {
      action: "resolve",
      threadId: "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e",
    }),
    { isError: true, text: "comment: that thread does not exist" },
  );
  assert.deepEqual(await call("show", { path: "Roadmap/chart.svg" }), {
    isError: false,
    text: "Showing Roadmap/chart.svg.",
  });
  assert.deepEqual(
    harness
      .events(turnId)
      .filter(
        (event) =>
          typeof event === "object" &&
          event !== null &&
          "type" in event &&
          (event.type === "question.asked" || event.type === "page.shown"),
      ),
    [
      {
        type: "question.asked",
        questionId: harness
          .events(turnId)
          .flatMap((event) =>
            typeof event === "object" &&
            event !== null &&
            "questionId" in event &&
            typeof event.questionId === "string"
              ? [event.questionId]
              : [],
          )[0],
        text: "Which quarter?",
        choices: ["Q1", "Q2"],
      },
      { type: "page.shown", path: "Roadmap/chart.svg" },
    ],
  );
  const acted = harness.messages.flatMap((message) =>
    message.type === "tool.call" ? [message.input] : [],
  );
  assert.deepEqual(acted[0], {
    action: "open",
    path: "Roadmap.md",
    find: "Ship the editor.",
    body: "This date moved.",
  });
  await passGate(1);
  await harness.wait("turn.ended");
});

test("a rejected write the agent made itself is told in the next tool result", async () => {
  const { harness, chatId, turnId, passGate, call } = await gatedTurn([
    gate("gate-1"),
  ]);
  harness.send({
    v: 1,
    type: "file.result",
    path: "Roadmap.md",
    by: { chatId, turnId, editId: "edit-1" },
    result: {
      kind: "rejected",
      reason: "A viewer's agent cannot edit. The change was undone",
    },
  });
  assert.deepEqual(await call("show", { path: "Roadmap.md" }), {
    isError: false,
    text: "Your change to Roadmap.md was rejected: A viewer's agent cannot edit. The change was undone.\n\nShowing Roadmap.md.",
  });
  assert.equal(
    (await call("show", { path: "Roadmap.md" })).text,
    "Showing Roadmap.md.",
  );
  await passGate(1);
  await harness.wait("turn.ended");
});

test("cancelling answers a waiting permission and question and closes the open edit", async () => {
  const { harness, chatId, turnId, reached, call } = await gatedTurn([
    { type: "text", text: "Writing" },
    notice("start-1", "edit_start"),
    gate("gate-1"),
  ]);
  harness.answer = (message) =>
    message.type === "edit.start" ? { ...message, type: "edit.opened" } : null;
  await reached(1);
  await call("edit_start", { path: "Roadmap.md" });
  const asking = call("ask", { question: "Sure?" });
  await harness.wait(
    "turn.event",
    (message) => message.event.type === "question.asked",
  );
  harness.send({ v: 1, type: "turn.cancel", chatId, turnId });
  assert.deepEqual(await asking, {
    isError: true,
    text: "The turn was cancelled.",
  });
  const ended = await harness.wait("turn.ended");
  assert.deepEqual(ended.result, { kind: "finished", stopReason: "cancelled" });
  assert.deepEqual(trail(harness, turnId), [
    "text Writing",
    "start Roadmap.md",
    "end turn_end",
    "ended",
  ]);
});

test("cancelling answers an edit_end still waiting for the server", async () => {
  const { harness, chatId, turnId, reached, passGate, call } = await gatedTurn([
    notice("start-1", "edit_start"),
    gate("gate-1"),
    { type: "text", text: "Q2" },
    notice("end-1", "edit_end"),
    gate("gate-2"),
  ]);
  harness.answer = (message) =>
    message.type === "edit.start" ? { ...message, type: "edit.opened" } : null;
  await reached(1);
  await call("edit_start", { path: "Roadmap.md" });
  await passGate(1);
  await reached(2);
  const ending = call("edit_end", {});
  await harness.wait("edit.end");
  harness.send({ v: 1, type: "turn.cancel", chatId, turnId });
  assert.deepEqual(await ending, {
    isError: true,
    text: "The turn was cancelled.",
  });
  await harness.wait("turn.ended");
});
