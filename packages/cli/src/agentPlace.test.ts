import assert from "node:assert/strict";
import { access, readdir } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { conotesHome, loadConnection } from "@conotes/runtime";
import { Tab, newChat, sendMessage, turnEnded } from "./testing/agentTabs";
import { localKeyFrom } from "./testing/localKey";
import { approve, eventually, startRemoteTeam } from "./testing/remoteTeam";
import { serverIn, startHome } from "./testing/teamHome";

const names = (folder: string): Promise<string[]> =>
  readdir(folder).catch(() => []);

test("a computer switches between local and remote without losing or sending chats", async () => {
  const team = await startRemoteTeam({ "Plan.md": "# Plan\n" });
  const home = await startHome(team);
  await home.post("/api/home/servers", { server: team.url });
  const approving = await serverIn(home, "approving");
  assert.ok(approving.state === "approving");
  await approve(team, team.ownerCookie, approving);
  const joined = async () => {
    const server = await serverIn(home, "joined");
    assert.ok(server.state === "joined");
    return server;
  };
  const { address, runtimeId } = await joined();
  const mode = (body: object) =>
    home.post("/api/home/servers/mode", { server: address, ...body });
  const share = await home.post("/api/home/servers/settings", {
    server: address,
    settings: { shared: true, membersUnlimited: true },
  });
  assert.equal(share.status, 200);

  assert.equal((await mode({ mode: "local" })).status, 200);
  const local = await joined();
  assert.equal(local.local, true);
  assert.equal(local.settings.shared, false);
  assert.equal(local.settings.membersUnlimited, false);

  const openTab = async () => {
    const key = await localKeyFrom(home.app.url);
    const tab = Tab.local(home.app.url, key, team.sockets);
    await tab.wait("workspaces.listed");
    await tab.join(team.workspaceId);
    return tab;
  };
  const tab = await openTab();
  const runtime = await home.app.runtimeOf(team.workspaceId);
  assert.ok(runtime);
  const chatId = await newChat(tab, { runtime }, "agent");
  await turnEnded(tab, chatId, sendMessage(tab, chatId, "Keep this here"));

  const folder = (await loadConnection(home.home, address))?.folder;
  assert.ok(folder);
  const here = join(conotesHome(home.home), "local", runtimeId, ".conotes");
  const chatFile = `${chatId}.jsonl`;
  const nowhereElse = async () => {
    assert.ok((await names(join(here, "chats"))).includes(chatFile));
    for (const root of [folder, team.folder])
      assert.ok(
        !(await names(join(root, ".conotes", "chats"))).includes(chatFile),
      );
  };
  await nowhereElse();

  for (const typed of ["", "example.com", "yes"]) {
    const refused = await mode({ mode: "remote", typed });
    assert.equal(refused.status, 400);
  }
  assert.equal((await mode({ mode: "remote" })).status, 400);
  assert.equal((await joined()).local, true);

  const typed = new URL(address).host;
  assert.equal((await mode({ mode: "remote", typed })).status, 200);
  const remote = await joined();
  assert.equal(remote.local, undefined);
  assert.equal(remote.settings.shared, false);
  await eventually(
    async () => (await joined()).online,
    "the computer online again",
  );
  await access(join(folder, "Plan.md"));
  await nowhereElse();

  assert.equal((await mode({ mode: "local" })).status, 200);
  const again = await openTab();
  const listed = await again.wait("chats.listed");
  assert.deepEqual(
    listed.chats.map((chat) => chat.id),
    [chatId],
  );
});
