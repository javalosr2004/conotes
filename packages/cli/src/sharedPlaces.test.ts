import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type { TurnState } from "@conotes/core";
import { answerPlaces, PlacesStore } from "@conotes/runtime";
import type { Tab } from "./testing/agentTabs";
import { sendMessage, turnEnded } from "./testing/agentTabs";
import {
  member,
  pairComputer,
  startRemoteTeam,
  teamTab,
} from "./testing/remoteTeam";
import type { Computer } from "./testing/remoteTeam";

function textOf(turn: TurnState): string {
  return turn.parts
    .flatMap((part) => (part.kind === "text" ? [part.text] : []))
    .join("");
}

async function said(tab: Tab, box: Computer, text = "Go"): Promise<string> {
  const chatId = randomUUID();
  tab.send({
    type: "chat.create",
    chatId,
    agent: { runtimeId: box.connection.runtimeId, agent: "where" },
  });
  await tab.wait("chat.changed", (message) => message.chat.id === chatId);
  tab.send({ type: "chat.open", chatId });
  await tab.wait("chat.opened", (message) => message.chatId === chatId);
  const turn = await turnEnded(tab, chatId, sendMessage(tab, chatId, text));
  assert.equal(turn.status, "finished");
  return textOf(turn);
}

async function membersUnlimited(ana: Tab, box: Computer): Promise<void> {
  ana.send({
    type: "runtime.configure",
    runtimeId: box.connection.runtimeId,
    change: { kind: "members", unlimited: true },
  });
  await ana.until(
    () =>
      ana.messages.some(
        (message) =>
          message.type === "runtime.changed" &&
          message.runtime.membersUnlimited,
      ) || null,
    "members without limits",
  );
}

async function sharedBox() {
  const team = await startRemoteTeam({ "Plan.md": "# Plan\n" });
  const code = await realpath(await mkdtemp(join(team.root, "code-")));
  await mkdir(join(code, "app"));
  await writeFile(join(code, "app", "main.ts"), "secret\n");
  const box = await pairComputer(team, {
    agents: {
      where: {
        askingMode: "default",
        scenario: { steps: [{ type: "sayWhere" }] },
        byPrompt: {
          "Read the app": {
            steps: [{ type: "readFile", path: join(code, "app", "main.ts") }],
          },
        },
      },
    },
  });
  const answer = await answerPlaces(
    new PlacesStore(box.home),
    {
      server: new URL(team.url).origin,
      workspaceId: box.connection.workspaceId,
      chatId: null,
      pages: [],
      change: {
        kind: "default",
        level: "workspace",
        places: [{ kind: "folder", path: join(code, "app") }],
      },
    },
    box.home,
  );
  assert.equal(answer.kind, "shown");
  const ana = await teamTab(team, team.ownerCookie);
  const { cookie, userId } = await member(team, "editor", "Bea");
  ana.send({
    type: "runtime.share",
    runtimeId: box.connection.runtimeId,
    shared: true,
  });
  await ana.wait("runtimes.listed", (message) =>
    message.runtimes.some((runtime) => runtime.shared),
  );
  const beaFolder = join(
    box.home,
    ".conotes",
    "people",
    box.connection.runtimeId,
    userId,
  );
  return {
    box,
    ana,
    bea: await teamTab(team, cookie),
    app: join(code, "app"),
    beaFolder,
  };
}

test("the owner's agents on their computer work in the folders they chose", async () => {
  const { box, ana, app } = await sharedBox();
  assert.equal(
    await said(ana, box),
    `Working in ${app} with ${box.mirror.folder}`,
  );
});

test("a member's confined turn never gets the owner's folders and stays in their own copy", async () => {
  const { box, bea, beaFolder } = await sharedBox();
  assert.equal(await said(bea, box), `Working in ${beaFolder}`);
});

test("a confined member's agent cannot read the owner's folders", async () => {
  const { box, ana, bea } = await sharedBox();
  assert.match(await said(bea, box, "Read the app"), /^Could not read /);
  assert.match(await said(ana, box, "Read the app"), /^Read .*: secret/);
});

test("with members' agents allowed to run without limits, their turns work in the owner's folders", async () => {
  const { box, ana, bea, app, beaFolder } = await sharedBox();
  await membersUnlimited(ana, box);
  assert.equal(await said(bea, box), `Working in ${app} with ${beaFolder}`);
});
