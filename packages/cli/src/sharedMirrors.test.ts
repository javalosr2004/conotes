import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type { TurnState } from "@conotes/core";
import type { Tab } from "./testing/agentTabs";
import { sendMessage, turnEnded } from "./testing/agentTabs";
import {
  eventually,
  member,
  pairComputer,
  startRemoteTeam,
  teamTab,
} from "./testing/remoteTeam";
import type { Computer, RemoteTeam } from "./testing/remoteTeam";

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
): Promise<string> {
  tab.send({
    type: "chat.create",
    chatId,
    agent: { runtimeId: computer.connection.runtimeId, agent: "claude" },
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
      claude: {
        scenario: { steps: [{ type: "text", text: "Done." }] },
        byPrompt: {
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
