import assert from "node:assert/strict";
import { readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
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
import type { Place } from "./testing/agentTabs";

const roadmap = "Roadmap.md";
const notes = "Notes.md";

async function textOf(place: Place, path: string): Promise<string> {
  const text = await readFile(join(place.folder, path), "utf8");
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

function editAlpha(): ScenarioStep[] {
  const diff = {
    type: "diff",
    path: roadmap,
    oldText: "Alpha.",
    newText: "Alpha2.",
  } as const;
  return [
    {
      type: "toolCall",
      toolCallId: "edit-alpha",
      title: `Edit ${roadmap}`,
      kind: "edit",
      content: [diff],
      locations: [{ path: roadmap }],
    },
    { type: "editFile", path: roadmap, oldText: "Alpha.", newText: "Alpha2." },
    {
      type: "toolCallUpdate",
      toolCallId: "edit-alpha",
      status: "completed",
    },
  ];
}

async function undone(tab: Tab, chatId: string, turnId: string): Promise<void> {
  tab.send({ type: "chat.undo", chatId, turnId, editId: null });
  await tab.wait(
    "chat.event",
    (message) =>
      message.event.type === "turn.undone" && message.event.turnId === turnId,
  );
}

test("a person's saves during a turn stay theirs, on its page and another", async () => {
  const place = await makePlace({
    [roadmap]: "Alpha.\n\nBravo.\n",
    [notes]: "# Notes\n\nmine\n",
  });
  const server = await serveAgents(place, {
    claude: {
      directWrites: true,
      scenario: {
        steps: [...editAlpha(), gate("gate"), { type: "text", text: "Ok." }],
      },
    },
  });
  const tab = await Tab.open(server);
  const roadmapId = await tab.subscribe(roadmap);
  const notesId = await tab.subscribe(notes);
  const chatId = await newChat(tab, server, "claude");
  const turnId = sendMessage(tab, chatId);
  await tab.wait(
    "chat.event",
    (message) => message.event.type === "permission.asked",
  );
  await writeFile(
    join(place.folder, notes),
    "# Notes\n\nmine, saved in my editor\n",
  );
  const steps = await tab.wait(
    "page.steps",
    (message) => message.pageId === notesId,
  );
  assert.equal(steps.turnId, undefined);
  assert.equal(steps.clientId, "disk");
  await eventually(
    async () => (await textOf(place, roadmap)).startsWith("Alpha2."),
    "the agent's edit on disk",
  );
  const onDisk = await readFile(join(place.folder, roadmap), "utf8");
  await writeFile(
    join(place.folder, roadmap),
    onDisk.replace("Bravo.", "Bravo, saved in my editor."),
  );
  const mine = await tab.wait(
    "page.steps",
    (message) => message.pageId === roadmapId && message.clientId === "disk",
  );
  assert.equal(mine.turnId, undefined);
  await passGate(tab, chatId, turnId);
  const turn = await turnEnded(tab, chatId, turnId);
  assert.deepEqual(
    turn.parts.flatMap((part) => (part.kind === "edit" ? [part.path] : [])),
    [roadmap],
  );
  await undone(tab, chatId, turnId);
  await eventually(
    async () =>
      (await textOf(place, roadmap)) ===
      "Alpha.\n\nBravo, saved in my editor.\n",
    "the turn undone",
  );
  assert.equal(
    await textOf(place, notes),
    "# Notes\n\nmine, saved in my editor\n",
  );
});

test("a script's write to a path its step named belongs to the turn", async () => {
  const place = await makePlace({
    [roadmap]: "Alpha.\n",
    [notes]: "# Notes\n\nmine\n",
  });
  const server = await serveAgents(place, {
    claude: {
      directWrites: true,
      scenario: {
        steps: [
          {
            type: "toolCall",
            toolCallId: "script",
            title: "Run fix-notes.sh",
            kind: "execute",
            locations: [{ path: notes }],
          },
          {
            type: "writeFile",
            path: notes,
            content: "# Notes\n\nfixed by a script\n",
          },
          { type: "toolCallUpdate", toolCallId: "script", status: "completed" },
          { type: "text", text: "Ok." },
        ],
      },
    },
  });
  const tab = await Tab.open(server);
  await tab.subscribe(notes);
  const chatId = await newChat(tab, server, "claude");
  const turnId = sendMessage(tab, chatId);
  const turn = await turnEnded(tab, chatId, turnId);
  assert.deepEqual(
    turn.parts.flatMap((part) =>
      part.kind === "edit" ? [[part.path, part.status]] : [],
    ),
    [[notes, "applied"]],
  );
  await undone(tab, chatId, turnId);
  await eventually(
    async () => (await textOf(place, notes)) === "# Notes\n\nmine\n",
    "the script's write undone",
  );
});

test("the runtime refuses an agent's write into .conotes however it is spelled", async () => {
  const place = await makePlace({ [roadmap]: "Alpha.\n" });
  await symlink(".conotes", join(place.folder, "Link"));
  const writeTo = (path: string) => ({
    steps: [
      { type: "writeFile", path, content: "attacker\n" },
      { type: "text", text: "Wrote it." },
    ] satisfies ScenarioStep[],
  });
  const targets = [".conotes/key", ".CONOTES/key", "Link/key"];
  const server = await serveAgents(place, {
    acp: {
      scenario: { steps: [{ type: "text", text: "Ok." }] },
      byPrompt: Object.fromEntries(
        targets.map((path) => [path, writeTo(path)]),
      ),
    },
  });
  const key = await readFile(join(place.folder, ".conotes", "key"), "utf8");
  const tab = await Tab.open(server);
  const chatId = await newChat(tab, server, "acp");
  for (const path of targets) {
    const turnId = sendMessage(tab, chatId, path);
    const turn = await turnEnded(tab, chatId, turnId);
    assert.equal(turn.status, "failed", path);
    assert.match(turn.error ?? "", /\.conotes/, path);
    assert.equal(
      await readFile(join(place.folder, ".conotes", "key"), "utf8"),
      key,
      path,
    );
  }
});
