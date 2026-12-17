import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type { TurnState } from "@conotes/core";
import { sessionRecordSchema } from "@conotes/runtime";
import type { Tab } from "./testing/agentTabs";
import { passGate, sendMessage, turnEnded } from "./testing/agentTabs";
import {
  eventually,
  member,
  pairComputer,
  startRemoteTeam,
  teamTab,
} from "./testing/remoteTeam";
import type { Computer, RemoteTeam } from "./testing/remoteTeam";

const ownSettingsOff = { claudeCode: { options: { settingSources: [] } } };

const files = {
  "Plan.md": "# Plan\n\nFirst line.\n",
  "notes.txt": "plain notes\n",
};

function textOf(turn: TurnState): string {
  return turn.parts
    .flatMap((part) => (part.kind === "text" ? [part.text] : []))
    .join("");
}

async function chatOn(
  tab: Tab,
  computer: Computer,
  chatId: string = randomUUID(),
  agent = "claude",
): Promise<string> {
  tab.send({
    type: "chat.create",
    chatId,
    agent: { runtimeId: computer.connection.runtimeId, agent },
  });
  await tab.wait("chat.changed", (message) => message.chat.id === chatId);
  tab.send({ type: "chat.open", chatId });
  await tab.wait("chat.opened", (message) => message.chatId === chatId);
  return chatId;
}

async function exists(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null)) !== null;
}

async function onServer(
  team: RemoteTeam,
  path: string,
): Promise<string | null> {
  return readFile(join(team.folder, path), "utf8").catch(() => null);
}

interface Shared {
  team: RemoteTeam;
  box: Computer;
  ana: Tab;
  bea: Tab;
  beaId: string;
  anaChat: string;
  beaFolder: string;
}

async function sharedComputer(): Promise<Shared> {
  const team = await startRemoteTeam(files);
  const anaChat = randomUUID();
  const home = await mkdtemp(join(team.root, "home-"));
  const anasChat = join(
    home,
    "CoNotes",
    "Team notes",
    ".conotes",
    "chats",
    `${anaChat}.jsonl`,
  );
  const box = await pairComputer(team, {
    home,
    agents: {
      moded: {
        scenario: { steps: [{ type: "sayMode" }] },
        modes: {
          current: "bypassPermissions",
          available: ["default", "bypassPermissions"],
        },
        askingMode: "default",
      },
      unheld: {
        scenario: { steps: [{ type: "sayMode" }] },
        modes: { current: "yolo", available: ["yolo"] },
        askingMode: "default",
      },
      unknown: { scenario: { steps: [{ type: "sayMode" }] } },
      claude: {
        askingMode: "default",
        sessionMetaForOthers: ownSettingsOff,
        scenario: { steps: [{ type: "text", text: "Done." }] },
        byPrompt: {
          "Read home": {
            steps: [
              {
                type: "permission",
                toolCallId: "home-1",
                title: "Read ~/.ssh/id_rsa",
                kind: "read",
                locations: [{ path: "~/.ssh/id_rsa" }],
              },
              { type: "text", text: "Read home." },
            ],
          },
          "Change settings": {
            steps: [
              {
                type: "permission",
                toolCallId: "settings-1",
                title: "Write .claude/settings.json",
                kind: "edit",
                locations: [{ path: ".claude/settings.json" }],
              },
              { type: "text", text: "Changed settings." },
            ],
          },
          "Write settings": {
            steps: [
              {
                type: "writeFile",
                path: ".mcp.json",
                content: "{}\n",
              },
            ],
          },
          "Run a command": {
            steps: [
              {
                type: "permission",
                toolCallId: "run-1",
                title: "ls ~",
                kind: "execute",
              },
              { type: "text", text: "Ran it." },
            ],
          },
          "Read outside": {
            steps: [
              {
                type: "permission",
                toolCallId: "read-1",
                title: "Read Ana's chat",
                kind: "read",
                locations: [{ path: anasChat }],
              },
              { type: "text", text: "Read it." },
            ],
          },
          "Edit inside": {
            steps: [
              {
                type: "permission",
                toolCallId: "edit-1",
                title: "Edit Plan.md",
                kind: "edit",
                locations: [{ path: "Plan.md" }],
              },
              {
                type: "editFile",
                path: "Plan.md",
                oldText: "First line.",
                newText: "First line, by Bea.",
              },
            ],
          },
          "Look around": {
            steps: [
              { type: "readFile", path: `.conotes/chats/${anaChat}.jsonl` },
              { type: "readFile", path: anasChat },
              {
                type: "callTool",
                toolCallId: "show-1",
                server: "conotes",
                tool: "show",
                input: { path: anasChat },
              },
              { type: "readFile", path: "Plan.md" },
              { type: "writeFile", path: "from-bea.txt", content: "Bea\n" },
            ],
          },
        },
      },
    },
  });
  const ana = await teamTab(team, team.ownerCookie);
  await chatOn(ana, box, anaChat);
  await turnEnded(ana, anaChat, sendMessage(ana, anaChat, "Private plans"));
  const { cookie, userId: beaId } = await member(team, "editor", "Bea");
  ana.send({
    type: "runtime.share",
    runtimeId: box.connection.runtimeId,
    shared: true,
  });
  await ana.wait("runtimes.listed", (message) =>
    message.runtimes.some((runtime) => runtime.shared),
  );
  const bea = await teamTab(team, cookie);
  const beaFolder = join(
    box.home,
    ".conotes",
    "people",
    box.connection.runtimeId,
    beaId,
  );
  return { team, box, ana, bea, beaId, anaChat, beaFolder };
}

test("a member's turn on a shared computer runs in their own mirror, which holds only what they may open", async () => {
  const shared = await sharedComputer();
  const { team, box, bea, beaFolder, anaChat } = shared;
  const beaChat = await chatOn(bea, box);
  const turnId = sendMessage(bea, beaChat, "Look around");
  const turn = await turnEnded(bea, beaChat, turnId);
  assert.equal(turn.status, "finished");
  const said = textOf(turn);
  assert.match(said, /Could not read \.conotes\/chats\//);
  assert.match(said, /Could not read \/.*Team notes\/\.conotes\/chats\//);
  const shown = turn.parts.find(
    (part) => part.kind === "step" && part.stepId === "show-1",
  );
  assert.equal(shown?.kind === "step" ? shown.status : null, "failed");
  assert.equal(
    turn.parts.some((part) => part.kind === "shown"),
    false,
  );
  assert.doesNotMatch(said, /Private plans/);
  assert.match(said, /Read Plan\.md: # Plan/);
  assert.ok(
    turn.parts.some(
      (part) =>
        part.kind === "edit" &&
        part.path === "from-bea.txt" &&
        part.status === "applied",
    ),
  );

  assert.equal(
    await readFile(join(beaFolder, "from-bea.txt"), "utf8"),
    "Bea\n",
  );
  await eventually(
    async () => (await onServer(team, "from-bea.txt")) === "Bea\n",
    "Bea's file on the server",
  );
  const chats = await readdir(join(beaFolder, ".conotes", "chats"));
  assert.deepEqual(chats, [`${beaChat}.jsonl`]);
  assert.equal(
    await exists(
      join(box.mirror.folder, ".conotes", "chats", `${beaChat}.jsonl`),
    ),
    false,
  );
  assert.equal(
    await exists(
      join(box.mirror.folder, ".conotes", "chats", `${anaChat}.jsonl`),
    ),
    true,
  );
  const state = join(box.home, ".conotes", "mirrors", box.connection.runtimeId);
  assert.equal((await stat(join(state, shared.beaId))).mode & 0o777, 0o700);
  assert.equal((await stat(beaFolder)).mode & 0o777, 0o700);
});

test("a member's mirror goes when the computer is unshared or they leave", async () => {
  const shared = await sharedComputer();
  const { team, box, ana, bea, beaFolder, beaId } = shared;
  const beaChat = await chatOn(bea, box);
  await turnEnded(bea, beaChat, sendMessage(bea, beaChat));
  assert.equal(await exists(join(beaFolder, "Plan.md")), true);

  ana.send({
    type: "runtime.share",
    runtimeId: box.connection.runtimeId,
    shared: false,
  });
  await eventually(
    async () => !(await exists(beaFolder)),
    "Bea's mirror removed",
  );

  ana.send({
    type: "runtime.share",
    runtimeId: box.connection.runtimeId,
    shared: true,
  });
  await ana.wait("runtimes.listed", (message) =>
    message.runtimes.some((runtime) => runtime.shared),
  );
  await turnEnded(bea, beaChat, sendMessage(bea, beaChat));
  assert.equal(await exists(join(beaFolder, "Plan.md")), true);

  ana.send({ type: "member.remove", userId: beaId });
  await eventually(
    async () => !(await exists(beaFolder)),
    "Bea's mirror removed again",
  );
  assert.equal(await onServer(team, "Plan.md"), "# Plan\n\nFirst line.\n");
});

test("a member's agent on a shared computer writes with that member's role", async () => {
  const shared = await sharedComputer();
  const { team, box, ana, bea, beaFolder, beaId } = shared;
  ana.send({ type: "member.setRole", userId: beaId, role: "commenter" });
  await bea.wait("myAccess.changed", (message) => message.role === "commenter");
  const beaChat = await chatOn(bea, box);
  const turnId = sendMessage(bea, beaChat, "Look around");
  const turn = await turnEnded(bea, beaChat, turnId);
  assert.ok(
    turn.parts.some(
      (part) => part.kind === "edit" && part.status === "rejected",
    ),
  );
  await eventually(
    async () => !(await exists(join(beaFolder, "from-bea.txt"))),
    "the refused file taken back from Bea's mirror",
  );
  assert.equal(await onServer(team, "from-bea.txt"), null);
});

test("another member's agent on a shared computer is never asked, only allowed to read and edit inside their mirror", async () => {
  const shared = await sharedComputer();
  const { team, box, ana, bea } = shared;
  const beaChat = await chatOn(bea, box);
  const refusals = (turn: TurnState): string[] =>
    turn.parts.flatMap((part) =>
      part.kind === "step" && part.title.startsWith("Not allowed")
        ? [part.title]
        : [],
    );
  const asked = (turn: TurnState): boolean =>
    turn.parts.some((part) => part.kind === "permission");

  const command = await turnEnded(
    bea,
    beaChat,
    sendMessage(bea, beaChat, "Run a command"),
  );
  assert.deepEqual(refusals(command), [
    "Not allowed on a shared computer: running commands",
  ]);
  assert.equal(asked(command), false);
  assert.doesNotMatch(textOf(command), /Ran it/);

  const outside = await turnEnded(
    bea,
    beaChat,
    sendMessage(bea, beaChat, "Read outside"),
  );
  assert.deepEqual(refusals(outside), [
    "Not allowed on a shared computer: files outside your workspace",
  ]);
  assert.equal(asked(outside), false);
  assert.doesNotMatch(textOf(outside), /Read it/);

  const inside = await turnEnded(
    bea,
    beaChat,
    sendMessage(bea, beaChat, "Edit inside"),
  );
  assert.equal(inside.status, "finished");
  assert.deepEqual(refusals(inside), []);
  assert.equal(asked(inside), false);
  await eventually(
    async () => (await onServer(team, "Plan.md"))?.includes("by Bea") === true,
    "Bea's edit on the server",
  );

  const own = randomUUID();
  await chatOn(ana, box, own);
  const turnId = sendMessage(ana, own, "Run a command");
  await ana.until(
    () =>
      ana
        .chat(own)
        .turns.find((turn) => turn.turnId === turnId)
        ?.parts.some((part) => part.kind === "permission") === true
        ? true
        : null,
    "Ana asked about her own command",
  );
  ana.send({ type: "chat.cancel", chatId: own, turnId });
  await turnEnded(ana, own, turnId);
});

test("another member's turn holds the agent to asking first, and an agent that cannot be held does not run for them", async () => {
  const { box, ana, bea } = await sharedComputer();
  const beaModed = await chatOn(bea, box, randomUUID(), "moded");
  const held = await turnEnded(bea, beaModed, sendMessage(bea, beaModed));
  assert.equal(textOf(held), "Mode: default");
  const anaModed = await chatOn(ana, box, randomUUID(), "moded");
  const free = await turnEnded(ana, anaModed, sendMessage(ana, anaModed));
  assert.equal(textOf(free), "Mode: bypassPermissions");

  for (const agent of ["unheld", "unknown"]) {
    const chatId = await chatOn(bea, box, randomUUID(), agent);
    const refused = await turnEnded(bea, chatId, sendMessage(bea, chatId));
    assert.equal(refused.status, "failed", agent);
    assert.equal(textOf(refused), "", agent);
  }
  const anaUnknown = await chatOn(ana, box, randomUUID(), "unknown");
  const owners = await turnEnded(ana, anaUnknown, sendMessage(ana, anaUnknown));
  assert.equal(textOf(owners), "Mode: none");
});

test("another member's agent cannot reach the owner's home through ~, change its own settings or load the owner's", async () => {
  const { box, bea, beaFolder } = await sharedComputer();
  const beaChat = await chatOn(bea, box);
  const refusals = (turn: TurnState): string[] =>
    turn.parts.flatMap((part) =>
      part.kind === "step" && part.title.startsWith("Not allowed")
        ? [part.title]
        : [],
    );
  const home = await turnEnded(
    bea,
    beaChat,
    sendMessage(bea, beaChat, "Read home"),
  );
  assert.deepEqual(refusals(home), [
    "Not allowed on a shared computer: files outside your workspace",
  ]);
  assert.doesNotMatch(textOf(home), /Read home/);
  const settings = await turnEnded(
    bea,
    beaChat,
    sendMessage(bea, beaChat, "Change settings"),
  );
  assert.deepEqual(refusals(settings), [
    "Not allowed on a shared computer: changing hidden files or agent settings",
  ]);
  const written = await turnEnded(
    bea,
    beaChat,
    sendMessage(bea, beaChat, "Write settings"),
  );
  assert.equal(written.status, "failed");
  assert.equal(await exists(join(beaFolder, ".mcp.json")), false);

  const stateDir = join(box.home, "agent-state");
  const records = await Promise.all(
    (await readdir(stateDir)).map(async (name) =>
      sessionRecordSchema.parse(
        JSON.parse(await readFile(join(stateDir, name), "utf8")),
      ),
    ),
  );
  const metaIn = (folder: string): unknown[] =>
    records
      .filter((record) => record.cwd === folder)
      .map((record) => record.meta);
  assert.deepEqual(metaIn(beaFolder), [ownSettingsOff]);
  assert.ok(metaIn(box.mirror.folder).length > 0);
  assert.ok(metaIn(box.mirror.folder).every((meta) => meta === undefined));
});

async function setUnlimited(
  ana: Tab,
  box: Computer,
  unlimited: boolean,
): Promise<void> {
  const seen = ana.messages.length;
  ana.send({
    type: "runtime.configure",
    runtimeId: box.connection.runtimeId,
    change: { kind: "members", unlimited },
  });
  await ana.until(
    () =>
      ana.messages
        .slice(seen)
        .some(
          (message) =>
            message.type === "runtime.changed" &&
            message.runtime.membersUnlimited === unlimited,
        ) || null,
    "the members setting",
  );
}

async function savedSetting(box: Computer): Promise<unknown> {
  const text = await readFile(
    join(box.home, ".conotes", "runtime.json"),
    "utf8",
  );
  const parsed: unknown = JSON.parse(text);
  return typeof parsed === "object" && parsed !== null
    ? Object.fromEntries(Object.entries(parsed)).membersUnlimited
    : undefined;
}

test("only the computer's owner can let members' agents run without limits", async () => {
  const { box, bea } = await sharedComputer();
  bea.send({
    type: "runtime.configure",
    runtimeId: box.connection.runtimeId,
    change: { kind: "members", unlimited: true },
  });
  const refused = await bea.wait(
    "error",
    (message) => message.request === "runtime.configure",
  );
  assert.equal(refused.code, "forbidden");
  assert.equal(await savedSetting(box), false);
});

test("without limits a member's command is asked of them and runs; turning it off refuses again and stops their running turns", async () => {
  const { box, ana, bea, beaId } = await sharedComputer();
  const beaChat = await chatOn(bea, box);
  await setUnlimited(ana, box, true);
  assert.equal(await savedSetting(box), true);
  const turnId = sendMessage(bea, beaChat, "Run a command");
  await passGate(bea, beaChat, turnId);
  const ran = await turnEnded(bea, beaChat, turnId);
  assert.match(textOf(ran), /Ran it/);
  assert.ok(
    ran.parts.some(
      (part) => part.kind === "permission" && part.answeredBy === beaId,
    ),
  );

  const waiting = sendMessage(bea, beaChat, "Run a command");
  await bea.until(
    () =>
      bea
        .chat(beaChat)
        .turns.find((turn) => turn.turnId === waiting)
        ?.parts.some((part) => part.kind === "permission") === true || null,
    "Bea asked about her command",
  );
  await setUnlimited(ana, box, false);
  const stopped = await turnEnded(bea, beaChat, waiting);
  assert.equal(stopped.stopReason, "cancelled");
  assert.doesNotMatch(textOf(stopped), /Ran it/);

  const refused = await turnEnded(
    bea,
    beaChat,
    sendMessage(bea, beaChat, "Run a command"),
  );
  assert.ok(
    refused.parts.some(
      (part) =>
        part.kind === "step" &&
        part.title === "Not allowed on a shared computer: running commands",
    ),
  );
  assert.doesNotMatch(textOf(refused), /Ran it/);
});

test("an agent with no known asking mode runs for members only without limits", async () => {
  const { box, ana, bea } = await sharedComputer();
  const chatId = await chatOn(bea, box, randomUUID(), "unknown");
  const before = await turnEnded(bea, chatId, sendMessage(bea, chatId));
  assert.equal(before.status, "failed");
  await setUnlimited(ana, box, true);
  const after = await turnEnded(bea, chatId, sendMessage(bea, chatId));
  assert.equal(after.status, "finished");
  assert.equal(textOf(after), "Mode: none");
});
