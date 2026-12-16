import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fakeScenarios } from "@conotes/runtime";
import type { FakeAgent, ScenarioStep } from "@conotes/runtime";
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

function editOf(
  id: string,
  oldText: string,
  newText: string,
  announced: "before" | "after" = "before",
  path = roadmap,
): ScenarioStep[] {
  const diff = { type: "diff", path, oldText, newText } as const;
  const details = {
    rawInput: { file_path: path, old_string: oldText, new_string: newText },
    content: [diff],
    locations: [{ path }],
  };
  return [
    {
      type: "toolCall",
      toolCallId: id,
      title: `Edit ${path}`,
      kind: "edit",
      name: "Edit",
      ...(announced === "before" ? details : {}),
    },
    { type: "editFile", path, oldText, newText },
    {
      type: "toolCallUpdate",
      toolCallId: id,
      status: "completed",
      ...(announced === "before" ? { content: [diff] } : details),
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

const blocks = "Alpha.\n\nBravo.\n\nCharlie.\n";

function twoEdits(
  name: string,
  first: [string, string],
  second: [string, string],
  gateFirst: boolean,
): FakeAgent {
  return {
    directWrites: true,
    scenario: {
      steps: [
        ...(gateFirst ? [gate(`${name}-gate-0`)] : []),
        ...editOf(`${name}-1`, ...first),
        gate(`${name}-gate-1`),
        ...editOf(`${name}-2`, ...second),
        { type: "text", text: "Done." },
      ],
    },
  };
}

const interleaved: Record<string, FakeAgent> = {
  alpha: twoEdits(
    "alpha",
    ["Alpha.", "Alpha2."],
    ["Alpha2.", "Alpha2.+"],
    false,
  ),
  charlie: twoEdits(
    "charlie",
    ["Charlie.", "Charlie2."],
    ["Charlie2.", "Charlie2.+"],
    true,
  ),
};

function appliedCount(tab: Tab, chatId: string, turnId: string): number {
  const turn = tab.chat(chatId).turns.find((item) => item.turnId === turnId);
  return (turn?.parts ?? []).filter(
    (part) => part.kind === "edit" && part.status === "applied",
  ).length;
}

async function runInterleaved(place: Place): Promise<{
  server: Served;
  tab: Tab;
  alpha: { chatId: string; turnId: string };
  charlie: { chatId: string; turnId: string };
}> {
  const server = await serveAgents(place, interleaved);
  const tab = await Tab.open(server);
  await tab.subscribe(roadmap);
  const alphaChat = await newChat(tab, server, "alpha");
  const charlieChat = await newChat(tab, server, "charlie");
  const alpha = { chatId: alphaChat, turnId: sendMessage(tab, alphaChat) };
  const charlie = {
    chatId: charlieChat,
    turnId: sendMessage(tab, charlieChat),
  };
  const applied = (
    turn: { chatId: string; turnId: string },
    count: number,
  ): Promise<boolean> =>
    tab.until(
      () => appliedCount(tab, turn.chatId, turn.turnId) >= count || null,
      `${String(count)} applied edits`,
    );
  await applied(alpha, 1);
  await passGate(tab, charlie.chatId, charlie.turnId, 1);
  await applied(charlie, 1);
  await passGate(tab, alpha.chatId, alpha.turnId, 1);
  await applied(alpha, 2);
  await passGate(tab, charlie.chatId, charlie.turnId, 2);
  for (const turn of [alpha, charlie]) {
    const ended = await turnEnded(tab, turn.chatId, turn.turnId);
    assert.equal(ended.status, "finished", ended.error ?? "");
  }
  await eventually(
    async () =>
      (await roadmapText(place)) === "Alpha2.+\n\nBravo.\n\nCharlie2.+\n",
    "both turns on disk",
  );
  return { server, tab, alpha, charlie };
}

async function undoTurn(
  tab: Tab,
  turn: { chatId: string; turnId: string },
): Promise<void> {
  tab.send({ type: "chat.open", chatId: turn.chatId });
  await tab.wait("chat.opened", (message) => message.chatId === turn.chatId);
  tab.send({ type: "chat.undo", ...turn, editId: null });
  await tab.until(
    () =>
      tab
        .of("chat.event")
        .some(
          (message) =>
            message.event.type === "turn.undone" &&
            message.event.turnId === turn.turnId,
        ) ||
      tab.of("undo.refused").find((message) => message.turnId === turn.turnId)
        ? true
        : null,
    "the undo",
  );
  const refused = tab
    .of("undo.refused")
    .find((message) => message.turnId === turn.turnId);
  assert.equal(refused, undefined, `undo refused: ${refused?.reason ?? ""}`);
}

for (const restart of [false, true]) {
  for (const order of ["alpha first", "charlie first"]) {
    test(`two chats' interleaved edits undo one turn at a time, ${order}${restart ? ", after a restart" : ""}`, async () => {
      const place = await makePlace({ [roadmap]: blocks });
      const run = await runInterleaved(place);
      let tab = run.tab;
      if (restart) {
        await run.tab.until(
          () =>
            run.tab.of("history.added").filter((m) => m.entry.kind === "turn")
              .length >= 2 || null,
          "both turn snapshots",
        );
        await run.server.close();
        tab = await Tab.open(await serveAgents(place, interleaved));
      }
      const [first, second] =
        order === "alpha first"
          ? [run.alpha, run.charlie]
          : [run.charlie, run.alpha];
      await undoTurn(tab, first);
      await eventually(
        async () =>
          (await roadmapText(place)) ===
          (order === "alpha first"
            ? "Alpha.\n\nBravo.\n\nCharlie2.+\n"
            : "Alpha2.+\n\nBravo.\n\nCharlie.\n"),
        `${order} undone alone`,
      );
      await undoTurn(tab, second);
      await eventually(
        async () => (await roadmapText(place)) === blocks,
        "both undone",
      );
    });
  }
}

test("two chats writing a page at the same moment each undo only their own edits", async () => {
  const place = await makePlace({ [roadmap]: blocks });
  const atOnce = (word: string, lag: number): FakeAgent => ({
    directWrites: true,
    scenario: {
      steps: [
        { type: "pause", ms: lag },
        ...editOf(`${word}-1`, `${word}.`, `${word}2.`),
        { type: "pause", ms: 400 },
        ...editOf(`${word}-2`, `${word}2.`, `${word}2.+`),
      ],
    },
  });
  const server = await serveAgents(place, {
    alpha: atOnce("Alpha", 0),
    charlie: atOnce("Charlie", 30),
  });
  const tab = await Tab.open(server);
  await tab.subscribe(roadmap);
  const alphaChat = await newChat(tab, server, "alpha");
  const charlieChat = await newChat(tab, server, "charlie");
  const alpha = { chatId: alphaChat, turnId: sendMessage(tab, alphaChat) };
  const charlie = {
    chatId: charlieChat,
    turnId: sendMessage(tab, charlieChat),
  };
  for (const turn of [alpha, charlie]) {
    const ended = await turnEnded(tab, turn.chatId, turn.turnId);
    assert.equal(ended.status, "finished", ended.error ?? "");
  }
  await eventually(
    async () =>
      (await roadmapText(place)) === "Alpha2.+\n\nBravo.\n\nCharlie2.+\n",
    "both turns on disk",
  );
  await undoTurn(tab, alpha);
  await eventually(
    async () =>
      (await roadmapText(place)) === "Alpha.\n\nBravo.\n\nCharlie2.+\n",
    "alpha undone alone",
  );
  await undoTurn(tab, charlie);
  await eventually(
    async () => (await roadmapText(place)) === blocks,
    "both undone",
  );
});

for (const restart of [false, true]) {
  test(`an agent's edit to a page nobody has open undoes${restart ? ", after a restart" : ""}`, async () => {
    const place = await makePlace({ [roadmap]: blocks });
    const agent: Record<string, FakeAgent> = {
      claude: {
        directWrites: true,
        scenario: { steps: editOf("edit-1", "Alpha.", "Alpha2.", "after") },
      },
    };
    const first = await serveAgents(place, agent);
    let tab = await Tab.open(first);
    const chatId = await newChat(tab, first, "claude");
    const turnId = sendMessage(tab, chatId);
    assert.equal((await turnEnded(tab, chatId, turnId)).status, "finished");
    await eventually(
      async () =>
        (await roadmapText(place)) === "Alpha2.\n\nBravo.\n\nCharlie.\n",
      "the edit on disk",
    );
    if (restart) {
      await first.close();
      tab = await Tab.open(await serveAgents(place, agent));
    }
    await undoTurn(tab, { chatId, turnId });
    await eventually(
      async () => (await roadmapText(place)) === blocks,
      "the edit undone",
    );
  });
}

test("a person's save to a page nobody has open during a turn stays theirs", async () => {
  const place = await makePlace({ [roadmap]: blocks });
  const server = await serveAgents(place, {
    claude: {
      directWrites: true,
      scenario: {
        steps: [
          gate("gate"),
          ...editOf("edit-1", "Alpha.", "Alpha2.", "after"),
        ],
      },
    },
  });
  const tab = await Tab.open(server);
  const chatId = await newChat(tab, server, "claude");
  const turnId = sendMessage(tab, chatId);
  await tab.wait(
    "chat.event",
    (message) => message.event.type === "permission.asked",
  );
  const mine = blocks.replace("Bravo.", "Bravo, mine.");
  await writeFile(join(place.folder, roadmap), mine);
  await server.runtime.settled();
  await passGate(tab, chatId, turnId);
  assert.equal((await turnEnded(tab, chatId, turnId)).status, "finished");
  await eventually(
    async () =>
      (await roadmapText(place)) === mine.replace("Alpha.", "Alpha2."),
    "the agent's edit on disk",
  );
  await undoTurn(tab, { chatId, turnId });
  await eventually(
    async () => (await roadmapText(place)) === mine,
    "only the agent's edit undone",
  );
});

test("an agent's edit to a plain file undoes, even when it lands before its step is seen", async () => {
  const data = "one\ntwo\nthree\n";
  const place = await makePlace({ [roadmap]: blocks, "data.txt": data });
  const server = await serveAgents(place, {
    claude: {
      directWrites: true,
      scenario: { steps: editOf("edit-1", "two", "TWO", "before", "data.txt") },
    },
  });
  const tab = await Tab.open(server);
  const chatId = await newChat(tab, server, "claude");
  const turnId = sendMessage(tab, chatId);
  assert.equal((await turnEnded(tab, chatId, turnId)).status, "finished");
  const dataText = () => readFile(join(place.folder, "data.txt"), "utf8");
  assert.equal(await dataText(), "one\nTWO\nthree\n");
  await undoTurn(tab, { chatId, turnId });
  await eventually(async () => (await dataText()) === data, "the file undone");
});

test("an agent's edit to a plain file too large to keep is shown, but its undo is refused as too large", async () => {
  const data = `one\ntwo\nthree\n${"x".repeat(2 * 1024 * 1024)}\n`;
  const place = await makePlace({ [roadmap]: blocks, "export.csv": data });
  const server = await serveAgents(place, {
    claude: {
      directWrites: true,
      scenario: {
        steps: editOf("edit-1", "two", "TWO", "before", "export.csv"),
      },
    },
  });
  const tab = await Tab.open(server);
  const chatId = await newChat(tab, server, "claude");
  const turnId = sendMessage(tab, chatId);
  assert.equal((await turnEnded(tab, chatId, turnId)).status, "finished");
  assert.equal(appliedCount(tab, chatId, turnId), 1);
  const edited = data.replace("two", "TWO");
  const dataText = () => readFile(join(place.folder, "export.csv"), "utf8");
  assert.equal(await dataText(), edited);
  tab.send({ type: "chat.undo", chatId, turnId, editId: null });
  const refused = await tab.wait("undo.refused");
  assert.deepEqual(
    [refused.reason, refused.paths],
    ["too-large", ["export.csv"]],
  );
  assert.equal(await dataText(), edited);
  await server.close();
});

test("an agent's deletion while another chat runs is credited to it and undone with its turn", async () => {
  const place = await makePlace({ [roadmap]: blocks });
  const server = await serveAgents(place, {
    alpha: {
      directWrites: true,
      scenario: { steps: editOf("cut", "Bravo.\n\n", "") },
    },
    charlie: { directWrites: true, scenario: { steps: [gate("hold")] } },
  });
  const tab = await Tab.open(server);
  await tab.subscribe(roadmap);
  const charlie = await newChat(tab, server, "charlie");
  const charlieTurn = sendMessage(tab, charlie);
  await tab.wait(
    "chat.event",
    (message) => message.event.type === "permission.asked",
  );
  const alpha = await newChat(tab, server, "alpha");
  const alphaTurn = sendMessage(tab, alpha);
  assert.equal((await turnEnded(tab, alpha, alphaTurn)).status, "finished");
  assert.equal(appliedCount(tab, alpha, alphaTurn), 1);
  await passGate(tab, charlie, charlieTurn);
  await turnEnded(tab, charlie, charlieTurn);
  assert.equal(await roadmapText(place), "Alpha.\n\nCharlie.\n");
  await undoTurn(tab, { chatId: alpha, turnId: alphaTurn });
  await eventually(
    async () => (await roadmapText(place)) === blocks,
    "the deletion undone",
  );
});
