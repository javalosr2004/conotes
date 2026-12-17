import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { homeViewSchema } from "@conotes/protocol";
import type { HomeView, JoinedServer } from "@conotes/protocol";
import {
  fakeCatalog,
  fakeScenarios,
  loadConnection,
  sourceToolBridge,
} from "@conotes/runtime";
import { startLocalApp } from "./home/localApp";
import type { LocalApp } from "./home/localApp";
import { turnReaches } from "./testing/agentTabs";
import {
  approve,
  eventually,
  runtimeSeen,
  startRemoteTeam,
  teamTab,
} from "./testing/remoteTeam";
import type { RemoteTeam } from "./testing/remoteTeam";
import { localKeyFrom } from "./testing/localKey";

interface Home {
  app: LocalApp;
  home: string;
  opened: string[];
  view: () => Promise<HomeView>;
  post: (path: string, body: unknown) => Promise<Response>;
}

async function startHome(team: RemoteTeam, home?: string): Promise<Home> {
  const root = home ?? (await mkdtemp(join(team.root, "home-")));
  const web = join(team.root, "web");
  const opened: string[] = [];
  const app = await startLocalApp({
    port: 0,
    home: root,
    here: root,
    webAppFolder: web,
    command: "conotes",
    toolBridge: sourceToolBridge(),
    catalog: fakeCatalog(
      { agent: { scenario: fakeScenarios.reply } },
      join(root, "agent-state"),
    ),
    pollMs: 20,
    openBrowser: (url) => opened.push(url),
  });
  team.cleanups.push(() => app.close());
  const key = await localKeyFrom(app.openLink());
  return {
    app,
    home: root,
    opened,
    post: (path, body) =>
      fetch(`${app.url}${path}`, {
        method: "POST",
        headers: { "X-CoNotes-Key": key, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    view: async () =>
      homeViewSchema.parse(
        await (
          await fetch(`${app.url}/api/home`, {
            headers: { "X-CoNotes-Key": key },
          })
        ).json(),
      ),
  };
}

async function serverIn(
  home: Home,
  state: JoinedServer["state"],
): Promise<JoinedServer> {
  let found: JoinedServer | undefined;
  await eventually(async () => {
    found = (await home.view()).servers.find((item) => item.state === state);
    return found !== undefined;
  }, `a server ${state}`);
  if (found === undefined) throw new Error(`No server ${state}`);
  return found;
}

test("joining a team server from the home pairs this computer, and a turn runs on it", async () => {
  const team = await startRemoteTeam({ "Plan.md": "# Plan\n" });
  const home = await startHome(team);
  const joined = await home.post("/api/home/servers", { server: team.url });
  assert.equal(joined.status, 200);
  const approving = await serverIn(home, "approving");
  assert.equal(approving.server, new URL(team.url).origin);
  if (approving.state !== "approving") throw new Error("not approving");
  assert.deepEqual(home.opened, [approving.link]);
  assert.equal(approving.link, `${approving.server}/pair#${approving.code}`);
  const again = await home.post("/api/home/servers", { server: team.url });
  assert.equal(again.status, 409);

  assert.equal((await approve(team, team.ownerCookie, approving)).status, 200);
  await eventually(
    async () =>
      (await home.view()).servers.some(
        (server) => server.state === "joined" && server.online,
      ),
    "the joined server online",
  );
  const done = await serverIn(home, "joined");
  assert.deepEqual(done, {
    state: "joined",
    server: approving.server,
    runtimeId: done.state === "joined" ? done.runtimeId : "",
    workspaceId: team.workspaceId,
    workspaceName: "Team notes",
    owner: "Ana",
    online: true,
    settings: {
      permissionDefault: "ask",
      agentHandoffs: 10,
      membersUnlimited: false,
      shared: false,
    },
  });
  const connection = await loadConnection(home.home, team.url);
  if (connection === null) throw new Error("The pairing was not saved");

  const tab = await teamTab(team, team.ownerCookie);
  await eventually(
    () => runtimeSeen(tab, connection.runtimeId)?.online === true,
    "the computer online in the team",
  );
  const chatId = randomUUID();
  tab.send({
    type: "chat.create",
    chatId,
    agent: { runtimeId: connection.runtimeId, agent: "agent" },
  });
  await tab.wait("chat.changed", (message) => message.chat.id === chatId);
  tab.send({ type: "chat.open", chatId });
  await tab.wait("chat.opened", (message) => message.chatId === chatId);
  const turnId = randomUUID();
  tab.send({ type: "chat.send", chatId, turnId, text: "Hi", context: null });
  const turn = await turnReaches(tab, chatId, turnId, ["finished", "failed"]);
  assert.equal(turn.status, "finished");
});

test("leaving a server forgets the pairing, and a joined server reconnects on the next start", async () => {
  const team = await startRemoteTeam({ "Plan.md": "# Plan\n" });
  const first = await startHome(team);
  await first.post("/api/home/servers", { server: team.url });
  const approving = await serverIn(first, "approving");
  if (approving.state !== "approving") throw new Error("not approving");
  await approve(team, team.ownerCookie, approving);
  await serverIn(first, "joined");
  await first.app.close();

  const second = await startHome(team, first.home);
  await eventually(async () => {
    const back = (await second.view()).servers[0];
    return back?.state === "joined" && back.online;
  }, "the joined server back online");
  assert.deepEqual(second.opened, []);
  const left = await second.post("/api/home/servers/leave", {
    server: team.url,
  });
  assert.equal(left.status, 200);
  assert.deepEqual((await second.view()).servers, []);
  assert.equal(await loadConnection(second.home, team.url), null);
});

test("a server's copy never lands in a local workspace of the same name, and is never opened as one", async () => {
  const team = await startRemoteTeam({ "Plan.md": "# Plan\n" });
  const home = await startHome(team);
  const created = await home.post("/api/home/workspaces", {
    name: "Team notes",
    location: join(home.home, "CoNotes"),
  });
  assert.equal(created.status, 200);
  await home.post("/api/home/servers", { server: team.url });
  const approving = await serverIn(home, "approving");
  if (approving.state !== "approving") throw new Error("not approving");
  await approve(team, team.ownerCookie, approving);
  await serverIn(home, "joined");
  const host = new URL(team.url).host.replace(/:/g, " ");
  const copy = join(home.home, "CoNotes", `Team notes (${host})`);
  await eventually(async () => {
    const response = await home.post("/api/home/open", { folder: copy });
    return response.status === 409;
  }, "the copy to be refused as a workspace");
});

test("no local workspace is made in, opened as, or wrapped around a server's copy", async () => {
  const team = await startRemoteTeam({ "Plan.md": "# Plan\n" });
  const home = await startHome(team);
  await home.post("/api/home/servers", { server: team.url });
  const approving = await serverIn(home, "approving");
  if (approving.state !== "approving") throw new Error("not approving");
  await approve(team, team.ownerCookie, approving);
  await serverIn(home, "joined");
  const mirror = (await loadConnection(home.home, team.url))?.folder ?? "";
  assert.notEqual(mirror, "");
  const refusals = await Promise.all([
    home.post("/api/home/workspaces", { name: "Diary", location: mirror }),
    home.post("/api/home/open", { folder: mirror }),
    home.post("/api/home/open", { folder: join(home.home, "CoNotes") }),
  ]);
  assert.deepEqual(
    refusals.map((response) => response.status),
    [409, 409, 409],
  );
  const created = await home.post("/api/home/workspaces", {
    name: "Diary",
    location: join(home.home, "CoNotes"),
  });
  assert.equal(created.status, 200);
});

test("sharing this computer with a joined server is set in the local app and reaches the server", async () => {
  const team = await startRemoteTeam({ "Plan.md": "# Plan\n" });
  const home = await startHome(team);
  await home.post("/api/home/servers", { server: team.url });
  const approving = await serverIn(home, "approving");
  if (approving.state !== "approving") throw new Error("not approving");
  await approve(team, team.ownerCookie, approving);
  const joined = await serverIn(home, "joined");
  if (joined.state !== "joined") throw new Error("not joined");
  assert.deepEqual(joined.settings, {
    permissionDefault: "ask",
    agentHandoffs: 10,
    membersUnlimited: false,
    shared: false,
  });
  const settings = {
    permissionDefault: "allow-workspace-changes",
    agentHandoffs: 3,
    membersUnlimited: false,
    shared: true,
  };
  const changed = await home.post("/api/home/servers/settings", {
    server: team.url,
    settings,
  });
  assert.equal(changed.status, 200);
  const tab = await teamTab(team, team.ownerCookie);
  await eventually(
    () =>
      tab.messages.some(
        (message) =>
          (message.type === "runtimes.listed" &&
            message.runtimes.some((runtime) => runtime.shared)) ||
          (message.type === "runtime.changed" && message.runtime.shared),
      ),
    "the server to see the computer shared",
  );
  const connection = await loadConnection(home.home, team.url);
  assert.equal(
    team.server.store.runtimes.get(connection?.runtimeId ?? "")?.shared,
    true,
  );
  const view = await home.view();
  assert.deepEqual(
    view.servers.map((server) =>
      server.state === "joined" ? server.settings : null,
    ),
    [settings],
  );
});

function conotesComputer(home: string, ...args: string[]): Promise<number> {
  const child = spawn(
    process.execPath,
    [
      "--import",
      "tsx",
      join(import.meta.dirname, "bin.ts"),
      "computer",
      ...args,
    ],
    { stdio: "ignore", env: { ...process.env, CONOTES_HOME: home } },
  );
  return new Promise((resolve) => {
    child.once("exit", (code) => {
      resolve(code ?? -1);
    });
  });
}

test("a setting changed from the command line survives the local app changing another one", async () => {
  const team = await startRemoteTeam({ "Plan.md": "# Plan\n" });
  const home = await startHome(team);
  await home.post("/api/home/servers", { server: team.url });
  const approving = await serverIn(home, "approving");
  if (approving.state !== "approving") throw new Error("not approving");
  await approve(team, team.ownerCookie, approving);
  await serverIn(home, "joined");
  const unlimited = await home.post("/api/home/servers/settings", {
    server: team.url,
    settings: { membersUnlimited: true },
  });
  assert.equal(unlimited.status, 200);
  assert.equal(await conotesComputer(home.home, "limits", team.url, "on"), 0);
  const settingsNow = async () => {
    const joined = (await home.view()).servers[0];
    return joined?.state === "joined" ? joined.settings : null;
  };
  await eventually(
    async () => (await settingsNow())?.membersUnlimited === false,
    "the local app to see limits back on",
  );
  const permissions = await home.post("/api/home/servers/settings", {
    server: team.url,
    settings: { permissionDefault: "allow-all" },
  });
  assert.equal(permissions.status, 200);
  assert.deepEqual(await settingsNow(), {
    permissionDefault: "allow-all",
    agentHandoffs: 10,
    membersUnlimited: false,
    shared: false,
  });
});
