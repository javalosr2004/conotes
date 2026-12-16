import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fakeScenarios } from "@conotes/runtime";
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
  "Roadmap.md": "## Q1\n\nShip the editor.\n",
  "notes.txt": "plain notes\n",
  "diagram.html": "<p>diagram</p>\n",
};

async function mirrored(
  computer: Computer,
  path: string,
): Promise<string | null> {
  return readFile(join(computer.mirror.folder, path), "utf8").catch(() => null);
}

async function onServer(
  team: RemoteTeam,
  path: string,
): Promise<string | null> {
  return readFile(join(team.folder, path), "utf8").catch(() => null);
}

async function chatOn(tab: Tab, computer: Computer): Promise<string> {
  const chatId = randomUUID();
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

for (const role of ["viewer", "commenter"] as const) {
  test(`a ${role}'s mirror cannot change the workspace`, async () => {
    const team = await startRemoteTeam(files);
    const { cookie } = await member(team, role, "Bea");
    const bea = await pairComputer(team, { cookie });
    const plan = (await mirrored(bea, "Plan.md")) ?? "";
    await writeFile(
      join(bea.mirror.folder, "Plan.md"),
      plan.replace("First line.", "First line, by Bea."),
    );
    await writeFile(join(bea.mirror.folder, "notes.txt"), "Bea's notes\n");
    await writeFile(join(bea.mirror.folder, "New.md"), "# New\n");
    await rm(join(bea.mirror.folder, "diagram.html"));
    await eventually(
      async () =>
        (await mirrored(bea, "Plan.md")) === plan &&
        (await mirrored(bea, "notes.txt")) === "plain notes\n" &&
        (await mirrored(bea, "New.md")) === null &&
        (await mirrored(bea, "diagram.html")) === "<p>diagram</p>\n",
      "the mirror put back",
    );
    assert.doesNotMatch((await onServer(team, "Plan.md")) ?? "", /by Bea/);
    assert.equal(await onServer(team, "notes.txt"), "plain notes\n");
    assert.equal(await onServer(team, "New.md"), null);
    const put = await fetch(`${team.url}/files/${team.workspaceId}/notes.txt`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${bea.connection.token}` },
      body: "forced\n",
    });
    assert.equal(put.status, 403);
    assert.equal(await onServer(team, "notes.txt"), "plain notes\n");
  });
}

test("a page rule that lowers an editor puts back only that page", async () => {
  const team = await startRemoteTeam(files);
  const { cookie, userId } = await member(team, "editor", "Bea");
  const owner = await teamTab(team, team.ownerCookie);
  owner.send({
    type: "grant.set",
    pageId: owner.pageId("Plan.md"),
    userId,
    role: "viewer",
  });
  await owner.wait("access.changed");
  const bea = await pairComputer(team, { cookie });
  const plan = (await mirrored(bea, "Plan.md")) ?? "";
  await writeFile(
    join(bea.mirror.folder, "Plan.md"),
    plan.replace("First line.", "First line, by Bea."),
  );
  await writeFile(join(bea.mirror.folder, "notes.txt"), "Bea's notes\n");
  await eventually(
    async () => (await onServer(team, "notes.txt")) === "Bea's notes\n",
    "Bea's notes on the server",
  );
  await eventually(
    async () => (await mirrored(bea, "Plan.md")) === plan,
    "the page put back",
  );
  assert.doesNotMatch((await onServer(team, "Plan.md")) ?? "", /by Bea/);
});

test("an agent on a remote computer edits with its owner's role, and its chat stays on that computer", async () => {
  const team = await startRemoteTeam(files);
  const ana = await pairComputer(team);
  const { cookie, userId } = await member(team, "editor", "Bea");
  const bea = await pairComputer(team, {
    cookie,
    agents: { claude: { scenario: fakeScenarios.edit } },
  });
  const tab = await teamTab(team, cookie);
  const chatId = await chatOn(tab, bea);
  const first = sendMessage(tab, chatId);
  assert.equal((await turnEnded(tab, chatId, first)).status, "finished");
  const edited = "Ship the editor and the chat.";
  await eventually(
    async () => (await onServer(team, "Roadmap.md"))?.includes(edited) === true,
    "the agent's edit on the server",
  );
  await eventually(
    async () => (await mirrored(ana, "Roadmap.md"))?.includes(edited) === true,
    "the agent's edit on Ana's computer",
  );
  const chatFile = `.conotes/chats/${chatId}.jsonl`;
  await eventually(
    async () => (await mirrored(bea, chatFile)) !== null,
    "the chat on Bea's computer",
  );
  assert.equal(await mirrored(ana, chatFile), null);
  tab.send({ type: "chat.undo", chatId, turnId: first, editId: null });
  await eventually(
    async () =>
      (await onServer(team, "Roadmap.md"))?.includes(edited) === false,
    "the undo on the server",
  );
  await eventually(
    async () => (await mirrored(bea, "Roadmap.md"))?.includes(edited) === false,
    "the undo on Bea's computer",
  );
  const owner = await teamTab(team, team.ownerCookie);
  owner.send({ type: "member.setRole", userId, role: "commenter" });
  await tab.wait("myAccess.changed", (message) => message.role === "commenter");
  const second = sendMessage(tab, chatId);
  await turnEnded(tab, chatId, second);
  assert.ok(
    tab
      .chat(chatId)
      .turns.find((turn) => turn.turnId === second)
      ?.parts.some(
        (part) => part.kind === "edit" && part.status === "rejected",
      ),
  );
  await eventually(
    async () => (await mirrored(bea, "Roadmap.md"))?.includes(edited) === false,
    "the refused edit put back on Bea's computer",
  );
  assert.equal((await onServer(team, "Roadmap.md"))?.includes(edited), false);
});
