import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fakeScenarios, nativeCall, q2Edit } from "@conotes/runtime";
import type { ScenarioStep } from "@conotes/runtime";
import {
  Tab,
  gate,
  makePlace,
  newChat,
  passGate,
  sendMessage,
  serveAgents,
  turnEnded,
} from "./testing/agentTabs";
import type { Place, Served } from "./testing/agentTabs";

const roadmap = "Roadmap.md";
const longEditSteps: ScenarioStep[] = [
  gate("gate-1"),
  { type: "text", text: "\n## Q2\n\n" },
  { type: "text", text: "- Ship comments\n" },
  gate("gate-2"),
  { type: "text", text: "Added Q2." },
];

async function roadmapText(place: Place): Promise<string> {
  const text = await readFile(join(place.folder, roadmap), "utf8");
  return text.replace(/^---\n[\s\S]*?\n---\n/, "");
}

async function eventually(
  check: () => Promise<boolean>,
  what: string,
): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (!(await check())) {
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${what}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function openLongEdit(
  tab: Tab,
  server: Served,
): Promise<{ chatId: string; turnId: string }> {
  const chatId = await newChat(tab, server, "long");
  const turnId = sendMessage(tab, chatId);
  await tab.wait(
    "chat.event",
    (message) => message.event.type === "permission.asked",
  );
  const opened = await server.runtime.callTool(chatId, "edit_start", {
    path: roadmap,
    find: "Ship the editor.",
    mode: "after",
  });
  assert.equal(opened.isError, false);
  await passGate(tab, chatId, turnId);
  await tab.wait(
    "preview.text",
    (message) => message.delta === "- Ship comments\n",
  );
  return { chatId, turnId };
}

test("a live Edit puts the agent's caret on the text and attributes the steps", async () => {
  const place = await makePlace();
  const server = await serveAgents(place, {
    claude: { scenario: fakeScenarios.streamedInput, directWrites: true },
  });
  const tab = await Tab.open(server);
  const pageId = await tab.subscribe(roadmap);
  const chatId = await newChat(tab, server, "claude");
  const turnId = sendMessage(tab, chatId);
  const caret = await tab.wait("presence.changed", (message) =>
    message.peers.some(
      (peer) => peer.turnId === turnId && peer.selection !== null,
    ),
  );
  const peer = caret.peers.find((item) => item.turnId === turnId);
  assert.equal(peer?.agent, true);
  assert.equal(peer.name, "Fake claude");
  assert.ok(
    peer.selection !== null && peer.selection.head !== peer.selection.anchor,
  );
  const steps = await tab.wait(
    "page.steps",
    (message) => message.turnId === turnId,
  );
  assert.deepEqual(
    { pageId: steps.pageId, editId: steps.editId, clientId: steps.clientId },
    { pageId, editId: "edit-1", clientId: `agent:${turnId}` },
  );
  const turn = await turnEnded(tab, chatId, turnId);
  assert.deepEqual(
    turn.parts.flatMap((part) =>
      part.kind === "edit" ? [[part.editId, part.via, part.status]] : [],
    ),
    [["edit-1", "tool", "applied"]],
  );
  await tab.wait("presence.changed", (message) =>
    message.peers.every((item) => item.turnId === undefined),
  );
  await eventually(
    async () =>
      (await roadmapText(place)).includes("Ship the editor and the chat."),
    "the edit on disk",
  );
  await server.close();
});

test("a long edit streams into the page as a preview and is committed at edit_end", async () => {
  const place = await makePlace();
  const server = await serveAgents(place, {
    long: { scenario: { steps: longEditSteps } },
  });
  const tab = await Tab.open(server);
  const pageId = await tab.subscribe(roadmap);
  const { chatId, turnId } = await openLongEdit(tab, server);
  const started = await tab.wait("preview.started");
  assert.equal(started.pageId, pageId);
  assert.equal(started.from, started.to);
  assert.deepEqual(
    tab
      .of("preview.text")
      .map((message) => message.delta)
      .join(""),
    "\n## Q2\n\n- Ship comments\n",
  );
  const closed = await server.runtime.callTool(chatId, "edit_end", {});
  assert.deepEqual(closed, { isError: false, text: "Applied to Roadmap.md." });
  const steps = await tab.wait(
    "page.steps",
    (message) => message.editId === started.editId,
  );
  assert.equal(steps.turnId, turnId);
  const ended = await tab.wait("preview.ended");
  assert.ok(tab.messages.indexOf(steps) < tab.messages.indexOf(ended));
  assert.ok(tab.messages.indexOf(started) < tab.messages.indexOf(steps));
  await passGate(tab, chatId, turnId, 2);
  const turn = await turnEnded(tab, chatId, turnId);
  assert.deepEqual(
    turn.parts.flatMap((part) =>
      part.kind === "edit" ? [[part.via, part.status, part.writing]] : [],
    ),
    [["stream", "applied", ""]],
  );
  await eventually(
    async () =>
      (await roadmapText(place)) ===
      "## Q1\n\nShip the editor.\n\n## Q2\n\n- Ship comments\n",
    "the long edit on disk",
  );
  await server.close();
});

test("cancelling mid long edit applies what was written as one change", async () => {
  const place = await makePlace();
  const server = await serveAgents(place, {
    long: { scenario: { steps: longEditSteps } },
  });
  const tab = await Tab.open(server);
  await tab.subscribe(roadmap);
  const { chatId, turnId } = await openLongEdit(tab, server);
  tab.send({ type: "chat.cancel", chatId, turnId });
  const turn = await turnEnded(tab, chatId, turnId);
  assert.equal(turn.stopReason, "cancelled");
  const edits = tab
    .of("page.steps")
    .filter((message) => message.turnId === turnId);
  assert.equal(edits.length, 1);
  assert.deepEqual(
    turn.parts.flatMap((part) => (part.kind === "edit" ? [part.status] : [])),
    ["applied"],
  );
  await eventually(
    async () => (await roadmapText(place)).includes("- Ship comments"),
    "the partial edit on disk",
  );
  await server.close();
});

test("a long edit closed with nothing written leaves the page alone and says so", async () => {
  const place = await makePlace();
  const server = await serveAgents(place, {
    long: {
      scenario: {
        steps: [
          { type: "text", text: "Replacing the Q1 line." },
          {
            type: "callTool",
            toolCallId: "start-1",
            server: "conotes",
            tool: "edit_start",
            input: { path: roadmap, find: "Ship the editor." },
          },
          { type: "thought", text: "The new Q1 line." },
          { type: "text", text: "\n" },
        ],
      },
    },
  });
  const tab = await Tab.open(server);
  await tab.subscribe(roadmap);
  const chatId = await newChat(tab, server, "long");
  const turnId = sendMessage(tab, chatId);
  const turn = await turnEnded(tab, chatId, turnId);
  assert.deepEqual(
    turn.parts.flatMap((part) =>
      part.kind === "edit" ? [[part.via, part.status]] : [],
    ),
    [["stream", "empty"]],
  );
  assert.deepEqual(
    tab.of("page.steps").filter((message) => message.turnId === turnId),
    [],
  );
  assert.equal(await roadmapText(place), "## Q1\n\nShip the editor.\n");
  await server.close();
});

test("a turn is undone, and undo is refused after a later edit of the same text", async () => {
  const place = await makePlace();
  const server = await serveAgents(place, {
    acp: { scenario: fakeScenarios.edit },
  });
  const tab = await Tab.open(server);
  const pageId = await tab.subscribe(roadmap);
  const chatId = await newChat(tab, server, "acp");
  const first = sendMessage(tab, chatId);
  await turnEnded(tab, chatId, first);
  const edited = await tab.wait(
    "page.steps",
    (message) => message.turnId === first,
  );
  assert.equal(edited.editId, "edit-1");
  const added = await tab.wait(
    "history.added",
    (message) => message.entry.kind === "turn",
  );
  assert.deepEqual(added.entry.turn, { chatId, turnId: first });
  tab.send({ type: "chat.undo", chatId, turnId: first, editId: null });
  await tab.wait(
    "chat.event",
    (message) => message.event.type === "turn.undone",
  );
  await eventually(
    async () => (await roadmapText(place)) === "## Q1\n\nShip the editor.\n",
    "the undo on disk",
  );
  tab.send({ type: "chat.undo", chatId, turnId: first, editId: null });
  const again = await tab.wait("undo.refused");
  assert.equal(again.reason, "already-undone");

  const second = sendMessage(tab, chatId);
  await turnEnded(tab, chatId, second);
  await eventually(
    async () => (await roadmapText(place)).includes("and the chat."),
    "the second edit on disk",
  );
  const onDisk = await readFile(join(place.folder, roadmap), "utf8");
  await writeFile(
    join(place.folder, roadmap),
    onDisk.replace("and the chat.", "and the chat, by March."),
  );
  await tab.wait("page.steps", (message) => message.clientId === "disk");
  tab.send({ type: "chat.undo", chatId, turnId: second, editId: null });
  const refused = await tab.wait(
    "undo.refused",
    (message) => message.turnId === second,
  );
  assert.deepEqual(
    { reason: refused.reason, paths: refused.paths, pageId },
    { reason: "later-edits", paths: [roadmap], pageId },
  );
  await server.close();
});

test("deleting a chat mid long edit ends its preview for everyone", async () => {
  const place = await makePlace();
  const server = await serveAgents(place, {
    long: { scenario: { steps: longEditSteps } },
  });
  const tab = await Tab.open(server);
  await tab.subscribe(roadmap);
  const { chatId } = await openLongEdit(tab, server);
  const started = await tab.wait("preview.started");
  tab.send({ type: "chat.delete", chatId });
  await tab.wait("chat.removed");
  await tab.wait(
    "preview.ended",
    (message) => message.editId === started.editId,
  );
  const later = await Tab.open(server);
  await later.subscribe(roadmap);
  assert.deepEqual(later.of("preview.started"), []);
  assert.equal(await roadmapText(place), "## Q1\n\nShip the editor.\n");
  await server.close();
});

test("a Claude Code edit streams into the page as a preview at its old text and gives way to its write", async () => {
  const place = await makePlace();
  const server = await serveAgents(place, {
    claude: {
      scenario: {
        steps: [
          ...nativeCall(q2Edit, 6, { pauseMs: 80 }),
          { type: "text", text: "Added Q2." },
        ],
      },
      claudeCode: true,
      directWrites: true,
    },
  });
  const tab = await Tab.open(server);
  const pageId = await tab.subscribe(roadmap);
  const chatId = await newChat(tab, server, "claude");
  const turnId = sendMessage(tab, chatId);
  const started = await tab.wait("preview.started");
  assert.deepEqual(
    { pageId: started.pageId, editId: started.editId, turnId: started.turnId },
    { pageId, editId: q2Edit.toolCallId, turnId },
  );
  assert.ok(started.from < started.to);
  const turn = await turnEnded(tab, chatId, turnId);
  const texts = tab.of("preview.text").map((message) => message.delta);
  assert.ok(texts.length > 1);
  assert.equal(texts.join(""), q2Edit.newText);
  const steps = tab
    .of("page.steps")
    .find((message) => message.editId === q2Edit.toolCallId);
  assert.ok(steps !== undefined);
  const ended = tab.of("preview.ended");
  assert.equal(ended.length, 1);
  assert.ok(
    tab.messages.indexOf(steps) < tab.messages.indexOf(ended[0] ?? steps),
  );
  assert.deepEqual(
    turn.parts.flatMap((part) =>
      part.kind === "edit" ? [[part.editId, part.via, part.status]] : [],
    ),
    [[q2Edit.toolCallId, "tool", "applied"]],
  );
  await eventually(
    async () => (await roadmapText(place)).includes("## Q2"),
    "the edit on disk",
  );
  await server.close();
});

test("edit_start on a folder is refused and the turn goes on", async () => {
  const place = await makePlace({ "Projects/Plan.md": "# Plan\n" });
  const server = await serveAgents(place, {
    claude: {
      scenario: {
        steps: [
          {
            type: "callTool",
            toolCallId: "start-1",
            server: "conotes",
            tool: "edit_start",
            input: { path: "Projects" },
          },
          { type: "text", text: "After the refusal." },
        ],
      },
    },
  });
  const tab = await Tab.open(server);
  const chatId = await newChat(tab, server, "claude");
  const turnId = sendMessage(tab, chatId);
  assert.equal((await turnEnded(tab, chatId, turnId)).status, "finished");
  await server.close();
});
