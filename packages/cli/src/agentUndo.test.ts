import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fakeScenarios } from "@conotes/runtime";
import type { FakeAgent, ScenarioStep } from "@conotes/runtime";
import {
  Tab,
  makePlace,
  newChat,
  sendMessage,
  serveAgents,
  turnEnded,
} from "./testing/agentTabs";
import type { Place } from "./testing/agentTabs";

const roadmap = "Roadmap.md";
const agents = {
  claude: { scenario: fakeScenarios.edit, directWrites: true },
};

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
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

test("a turn undoes after a restart from its history, keeping what the person wrote before it", async () => {
  const place = await makePlace();
  const first = await serveAgents(place, agents);
  const tab = await Tab.open(first);
  await tab.subscribe(roadmap);
  const onDisk = await readFile(join(place.folder, roadmap), "utf8");
  await writeFile(
    join(place.folder, roadmap),
    `${onDisk}\nTyped by a person.\n`,
  );
  await tab.wait("page.steps", (message) => message.clientId === "disk");
  const chatId = await newChat(tab, first, "claude");
  const turnId = sendMessage(tab, chatId, "Mention the chat");
  assert.equal((await turnEnded(tab, chatId, turnId)).status, "finished");
  const kinds = await tab.until(() => {
    const added = tab.of("history.added").map((message) => message.entry);
    return added.some((entry) => entry.kind === "turn") ? added : null;
  }, "the turn's snapshot");
  assert.deepEqual(
    kinds.map((entry) => entry.kind),
    ["snapshot", "turn"],
  );
  await first.close();

  const second = await serveAgents(place, agents);
  const again = await Tab.open(second);
  await again.subscribe(roadmap);
  again.send({ type: "chat.open", chatId });
  await again.wait("chat.opened", (message) => message.chatId === chatId);
  again.send({ type: "chat.undo", chatId, turnId, editId: null });
  await again.wait(
    "chat.event",
    (message) => message.event.type === "turn.undone",
  );
  await eventually(
    async () =>
      (await roadmapText(place)) ===
      "## Q1\n\nShip the editor.\n\nTyped by a person.\n",
    "the undo on disk",
  );
  again.send({ type: "chat.undo", chatId, turnId, editId: null });
  const refused = await again.wait("undo.refused");
  assert.equal(refused.reason, "already-undone");
  await second.close();
});

test("after a restart, undo is refused when later edits touched the same text", async () => {
  const place = await makePlace();
  const first = await serveAgents(place, agents);
  const tab = await Tab.open(first);
  await tab.subscribe(roadmap);
  const chatId = await newChat(tab, first, "claude");
  const turnId = sendMessage(tab, chatId, "Mention the chat");
  await turnEnded(tab, chatId, turnId);
  await tab.wait("history.added", (message) => message.entry.kind === "turn");
  await first.close();
  const edited = await readFile(join(place.folder, roadmap), "utf8");
  await writeFile(
    join(place.folder, roadmap),
    edited.replace("and the chat.", "and the chat, by March."),
  );

  const second = await serveAgents(place, agents);
  const again = await Tab.open(second);
  await again.subscribe(roadmap);
  again.send({ type: "chat.undo", chatId, turnId, editId: null });
  const refused = await again.wait("undo.refused");
  assert.deepEqual([refused.reason, refused.paths], ["later-edits", [roadmap]]);
  await second.close();
});

function editOf(id: string, oldText: string, newText: string): ScenarioStep[] {
  const diff = { type: "diff", path: roadmap, oldText, newText } as const;
  return [
    {
      type: "toolCall",
      toolCallId: id,
      title: `Edit ${roadmap}`,
      kind: "edit",
      name: "Edit",
      rawInput: {
        file_path: roadmap,
        old_string: oldText,
        new_string: newText,
      },
      content: [diff],
      locations: [{ path: roadmap }],
    },
    { type: "editFile", path: roadmap, oldText, newText },
    {
      type: "toolCallUpdate",
      toolCallId: id,
      status: "completed",
      content: [diff],
    },
  ];
}

test("after a restart, one of two edits to a page is not undone alone", async () => {
  const place = await makePlace();
  const twice: Record<string, FakeAgent> = {
    claude: {
      directWrites: true,
      scenario: {
        steps: [
          ...editOf("edit-1", "Ship the editor.", "Ship the editor and chat."),
          { type: "pause", ms: 400 },
          ...editOf("edit-2", "and chat.", "and chat, then comments."),
        ],
      },
    },
  };
  const first = await serveAgents(place, twice);
  const tab = await Tab.open(first);
  await tab.subscribe(roadmap);
  const chatId = await newChat(tab, first, "claude");
  const turnId = sendMessage(tab, chatId, "Edit twice");
  await turnEnded(tab, chatId, turnId);
  await tab.wait("history.added", (message) => message.entry.kind === "turn");
  await first.close();

  const second = await serveAgents(place, twice);
  const again = await Tab.open(second);
  again.send({ type: "chat.open", chatId });
  const opened = await again.wait(
    "chat.opened",
    (message) => message.chatId === chatId,
  );
  const applied = opened.events.flatMap((event) =>
    event.type === "edit.applied" ? [event.editId] : [],
  );
  assert.equal(applied.length, 2);
  again.send({ type: "chat.undo", chatId, turnId, editId: applied[0] ?? null });
  const refused = await again.wait("undo.refused");
  assert.deepEqual([refused.reason, refused.paths], ["later-edits", [roadmap]]);
  again.send({ type: "chat.undo", chatId, turnId, editId: null });
  await eventually(
    async () => (await roadmapText(place)) === "## Q1\n\nShip the editor.\n",
    "the whole turn undone",
  );
  await second.close();
});
