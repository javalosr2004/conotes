import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import {
  pairingPreviewSchema,
  pairingStartedSchema,
  pairingStateSchema,
} from "@conotes/protocol";
import type { Connection } from "@conotes/protocol";
import {
  ComputerSettings,
  computerHeader,
  loadConnection,
  loadConnections,
  newKeyPair,
  saveConnection,
} from "@conotes/runtime";
import { sendMessage, turnReaches } from "./testing/agentTabs";
import {
  approve,
  eventually,
  member,
  pairComputer,
  runtimeSeen,
  startRemoteTeam,
  teamTab,
} from "./testing/remoteTeam";
import type { RemoteTeam } from "./testing/remoteTeam";
import { serverIn, startHome } from "./testing/teamHome";
import type { Home } from "./testing/teamHome";

const files = {
  "Plan.md": "# Plan\n\nFirst line.\n\nSecond line.\n",
  "notes.txt": "plain notes\n",
  "kept.txt": "kept on the server\n",
};

async function joinedOnline(home: Home): Promise<void> {
  await eventually(
    async () =>
      (await home.view()).servers.some(
        (server) => server.state === "joined" && server.online,
      ),
    "the joined server online",
  );
}

async function joinTeam(
  team: RemoteTeam,
  home: Home,
  cookie = team.ownerCookie,
): Promise<Connection & { folder: string }> {
  await home.post("/api/home/servers", { server: team.url, mode: "remote" });
  const approving = await serverIn(home, "approving");
  if (approving.state !== "approving") throw new Error("not approving");
  assert.equal((await approve(team, cookie, approving)).status, 200);
  await joinedOnline(home);
  const connection = await loadConnection(home.home, team.url);
  if (connection?.folder === undefined) throw new Error("no folder was saved");
  return { ...connection, folder: connection.folder };
}

async function leave(team: RemoteTeam, home: Home): Promise<void> {
  const left = await home.post("/api/home/servers/leave", { server: team.url });
  assert.equal(left.status, 200);
}

function read(folder: string, path: string): Promise<string> {
  return readFile(join(folder, path), "utf8").catch(() => "");
}

async function copied(folder: string): Promise<void> {
  await eventually(
    async () =>
      (await read(folder, "Plan.md")).includes("Second line.") &&
      (await read(folder, "kept.txt")) !== "" &&
      (await read(folder, "notes.txt")) !== "" &&
      (await read(folder, ".conotes/workspace.json")) !== "",
    "the workspace in its folder",
  );
}

function computersOn(team: RemoteTeam): string[] {
  return team.server.store.runtimes
    .inWorkspace(team.workspaceId)
    .map(({ id }) => id);
}

const settings = {
  permissionDefault: "allow-workspace-changes",
  agentHandoffs: 3,
  membersUnlimited: true,
  shared: true,
};

const afterReturning = {
  permissionDefault: "ask",
  agentHandoffs: 3,
  membersUnlimited: false,
  shared: false,
};

async function askToReturn(team: RemoteTeam, home: string) {
  const proof = await computerHeader(home, new URL(team.url).origin);
  const reply = await fetch(`${team.url}/api/pairing`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...proof },
    body: JSON.stringify({
      name: "Any name",
      publicKey: newKeyPair().publicKey,
    }),
  });
  return pairingStartedSchema.parse(await reply.json());
}

async function workWhileAway(folder: string): Promise<void> {
  const plan = await read(folder, "Plan.md");
  await writeFile(
    join(folder, "Plan.md"),
    plan.replace("Second line.", "Second line, edited away."),
  );
  await writeFile(join(folder, "notes.txt"), "notes edited away\n");
  await writeFile(join(folder, "New.md"), "# New\n\nWritten away.\n");
  await rm(join(folder, "kept.txt"));
}

async function arrived(team: RemoteTeam, folder: string): Promise<void> {
  await eventually(
    async () =>
      (await read(team.folder, "Plan.md")).includes("edited away") &&
      (await read(team.folder, "notes.txt")) === "notes edited away\n" &&
      (await read(team.folder, "New.md")).includes("Written away.") &&
      (await read(folder, "kept.txt")) === files["kept.txt"],
    "the work done while away on the server",
  );
  assert.equal(await read(team.folder, "kept.txt"), files["kept.txt"]);
}

test("a computer that left a server and joins again is the same computer, with its chats, jobs and folder", async () => {
  const team = await startRemoteTeam(files);
  const home = await startHome(team);
  const first = await joinTeam(team, home);
  await copied(first.folder);
  await home.post("/api/home/servers/settings", { server: team.url, settings });
  const tab = await teamTab(team, team.ownerCookie);
  const chatId = randomUUID();
  const jobId = randomUUID();
  const agent = { runtimeId: first.runtimeId, agent: "agent" };
  await eventually(
    () => runtimeSeen(tab, first.runtimeId)?.agents.length !== 0,
    "the computer's agents",
  );
  tab.send({ type: "chat.create", chatId, agent });
  await tab.wait("chat.changed", (message) => message.chat.id === chatId);
  tab.send({ type: "chat.open", chatId });
  await tab.wait("chat.opened", (message) => message.chatId === chatId);
  tab.send({
    type: "job.create",
    jobId,
    chatId: randomUUID(),
    agent,
    name: "Digest",
    prompt: "Summarize.",
    schedule: null,
  });

  await leave(team, home);
  await workWhileAway(first.folder);
  const again = await joinTeam(team, home);

  assert.deepEqual(computersOn(team), [first.runtimeId]);
  assert.equal(again.runtimeId, first.runtimeId);
  assert.notEqual(again.token, first.token);
  assert.equal(again.folder, first.folder);
  await arrived(team, first.folder);
  const joined = await serverIn(home, "joined");
  assert.deepEqual(
    joined.state === "joined" && joined.settings,
    afterReturning,
  );
  const turnId = sendMessage(tab, chatId, "Hi");
  assert.equal(
    (await turnReaches(tab, chatId, turnId, ["finished", "failed"])).status,
    "finished",
  );
  const before = tab.messages.length;
  tab.send({ type: "job.runNow", jobId, turnId: randomUUID() });
  await eventually(
    () =>
      tab.messages
        .slice(before)
        .some(
          (message) =>
            message.type === "chat.changed" &&
            message.chat.agent.runtimeId === first.runtimeId &&
            message.chat.id !== chatId,
        ),
    "the job running on the computer that came back",
  );
});

test("a computer removed on the server and joined again keeps its id and the work in its folder", async () => {
  const team = await startRemoteTeam(files);
  const home = await startHome(team);
  const first = await joinTeam(team, home);
  await copied(first.folder);
  const tab = await teamTab(team, team.ownerCookie);
  tab.send({ type: "runtime.forget", runtimeId: first.runtimeId });
  await serverIn(home, "failed");
  assert.deepEqual(computersOn(team), []);
  await workWhileAway(first.folder);
  const again = await joinTeam(team, home);
  assert.deepEqual(computersOn(team), [first.runtimeId]);
  assert.equal(again.folder, first.folder);
  await arrived(team, first.folder);
  await eventually(
    () => runtimeSeen(tab, first.runtimeId)?.online === true,
    "the computer listed again",
  );
});

test("conotes connect after leaving is the same computer, also when told to use its old folder", async () => {
  const team = await startRemoteTeam(files);
  const home = await startHome(team);
  const first = await joinTeam(team, home);
  await copied(first.folder);
  await leave(team, home);
  await home.app.close();
  const again = await pairComputer(team, { home: home.home });
  assert.equal(again.connection.runtimeId, first.runtimeId);
  assert.equal(again.mirror.folder, first.folder);
  assert.deepEqual(computersOn(team), [first.runtimeId]);
});

test("a computer connected by an older CoNotes is known once it has connected with this one", async () => {
  const team = await startRemoteTeam(files);
  const keys = newKeyPair();
  const started = pairingStartedSchema.parse(
    (
      await team.call("/api/pairing", {
        name: "Laptop",
        publicKey: keys.publicKey,
      })
    ).body,
  );
  await approve(team, team.ownerCookie, started);
  const state = pairingStateSchema.parse(
    (await team.call("/api/pairing/state", { token: started.pairingId })).body,
  );
  if (state.state !== "approved") throw new Error("not approved");
  const { runtimeId, token, workspaceId, workspaceName, owner } = state;
  const root = await mkdtemp(join(team.root, "home-"));
  await saveConnection(root, {
    server: team.url,
    runtimeId,
    token,
    workspaceId,
    workspaceName,
    owner,
    ...keys,
  });
  const home = await startHome(team, root);
  await joinedOnline(home);
  await leave(team, home);
  const again = await joinTeam(team, home);
  assert.equal(again.runtimeId, runtimeId);
  assert.deepEqual(computersOn(team), [runtimeId]);
});

test("another person never takes over a computer, not even from the same machine or with its proof", async () => {
  const team = await startRemoteTeam(files);
  const bea = await member(team, "editor", "Bea");
  const home = await startHome(team);
  const anas = await joinTeam(team, home);
  await copied(anas.folder);
  const anasRow = team.server.store.runtimes.get(anas.runtimeId);
  await leave(team, home);

  const started = await askToReturn(team, home.home);
  await approve(team, bea.cookie, started);
  const taken = pairingStateSchema.parse(
    (await team.call("/api/pairing/state", { token: started.pairingId })).body,
  );
  assert.ok(taken.state === "approved");
  assert.notEqual(taken.runtimeId, anas.runtimeId);

  const beas = await joinTeam(team, home, bea.cookie);
  assert.notEqual(beas.runtimeId, anas.runtimeId);
  assert.notEqual(beas.folder, anas.folder);
  assert.equal(
    team.server.store.runtimes.get(beas.runtimeId)?.ownerId,
    bea.userId,
  );
  assert.deepEqual(team.server.store.runtimes.get(anas.runtimeId), anasRow);
  assert.deepEqual(
    team.server.store.runtimes.byToken(anas.token)?.id,
    anas.runtimeId,
  );
});

test("two computers with the same name stay two computers", async () => {
  const team = await startRemoteTeam(files);
  const one = await startHome(team);
  const two = await startHome(team);
  const first = await joinTeam(team, one);
  const second = await joinTeam(team, two);
  const names = team.server.store.runtimes
    .inWorkspace(team.workspaceId)
    .map(({ name }) => name);
  assert.equal(names.length, 2);
  assert.equal(names[0], names[1]);
  await leave(team, one);
  await joinTeam(team, one);
  assert.deepEqual(
    computersOn(team).sort(),
    [first.runtimeId, second.runtimeId].sort(),
  );
});

test("removing an offline entry leaves the online one, its folder and the pages alone", async () => {
  const team = await startRemoteTeam(files);
  const stale = await pairComputer(team);
  const live = await pairComputer(team);
  await stale.close();
  const tab = await teamTab(team, team.ownerCookie);
  tab.send({
    type: "runtime.forget",
    runtimeId: stale.connection.runtimeId,
  });
  await eventually(
    () => computersOn(team).length === 1,
    "the offline entry gone",
  );
  assert.deepEqual(computersOn(team), [live.connection.runtimeId]);
  assert.equal(live.online(), true);
  await writeFile(join(live.mirror.folder, "notes.txt"), "still in sync\n");
  await eventually(
    async () => (await read(team.folder, "notes.txt")) === "still in sync\n",
    "the online computer still syncing",
  );
  assert.equal(await read(stale.mirror.folder, "notes.txt"), "plain notes\n");
  assert.match(await read(team.folder, "Plan.md"), /Second line\./);
});

test("a folder that is gone, or opened as a workspace of its own, is not used again and deletes nothing", async () => {
  const team = await startRemoteTeam(files);
  const home = await startHome(team);
  const first = await joinTeam(team, home);
  await copied(first.folder);
  await leave(team, home);
  await rename(first.folder, `${first.folder} moved`);
  const second = await joinTeam(team, home);
  assert.equal(second.runtimeId, first.runtimeId);
  await copied(second.folder);

  await leave(team, home);
  const opened = await home.post("/api/home/open", { folder: second.folder });
  assert.equal(opened.status, 200);
  const third = await joinTeam(team, home);
  assert.equal(third.runtimeId, first.runtimeId);
  assert.notEqual(third.folder, second.folder);
  await copied(third.folder);
  await writeFile(join(third.folder, "notes.txt"), "from the new folder\n");
  await eventually(
    async () =>
      (await read(team.folder, "notes.txt")) === "from the new folder\n",
    "the new folder in sync",
  );
  assert.equal(await read(team.folder, "kept.txt"), files["kept.txt"]);
  assert.match(await read(team.folder, "Plan.md"), /Second line\./);
});

test("a connected computer whose folder changed or vanished copies the pages again and deletes nothing", async () => {
  const team = await startRemoteTeam(files);
  const first = await pairComputer(team);
  await copied(first.mirror.folder);
  await first.close();
  const folder = join(first.home, "Elsewhere");
  const moved = await pairComputer(team, { home: first.home, folder });
  assert.equal(moved.mirror.folder, folder);
  await copied(folder);
  await moved.close();
  await rm(folder, { recursive: true });
  const back = await pairComputer(team, { home: first.home });
  assert.equal(back.mirror.folder, folder);
  await copied(folder);
  assert.equal(await read(team.folder, "kept.txt"), files["kept.txt"]);
  assert.equal(Object.keys(await loadConnections(first.home)).length, 1);
});

for (const how of ["leaves", "is removed"]) {
  test(`a shared computer that ${how} and comes back is named in the approval and shared with nobody`, async () => {
    const team = await startRemoteTeam(files);
    const bea = await member(team, "editor", "Bea");
    const home = await startHome(team);
    const first = await joinTeam(team, home);
    await home.post("/api/home/servers/settings", {
      server: team.url,
      settings,
    });
    const beas = await teamTab(team, bea.cookie);
    await eventually(
      () => runtimeSeen(beas, first.runtimeId)?.shared === true,
      "the computer shared with Bea",
    );
    if (how === "leaves") await leave(team, home);
    else {
      const anas = await teamTab(team, team.ownerCookie);
      anas.send({ type: "runtime.forget", runtimeId: first.runtimeId });
      await serverIn(home, "failed");
    }

    const started = await askToReturn(team, home.home);
    const reconnects = async (cookie: string) => {
      const { code } = started;
      const reply = await team.call("/api/pairing/preview", { code }, cookie);
      return pairingPreviewSchema
        .parse(reply.body)
        .workspaces.find(({ id }) => id === team.workspaceId)?.reconnects;
    };
    assert.equal(await reconnects(bea.cookie), null);
    assert.equal(
      await reconnects(team.ownerCookie),
      (await ComputerSettings.of(home.home)).current.name,
    );
    await approve(team, team.ownerCookie, started);
    assert.deepEqual(computersOn(team), [first.runtimeId]);
    assert.equal(
      team.server.store.runtimes.get(first.runtimeId)?.shared,
      false,
    );
    await eventually(
      () => runtimeSeen(beas, first.runtimeId) === null,
      "the computer gone from Bea's list",
    );

    await joinTeam(team, home);
    const joined = await serverIn(home, "joined");
    assert.deepEqual(
      joined.state === "joined" && joined.settings,
      afterReturning,
    );
    const anas = await teamTab(team, team.ownerCookie);
    await eventually(
      () => runtimeSeen(anas, first.runtimeId)?.online === true,
      "the computer online for Ana",
    );
    assert.equal(runtimeSeen(anas, first.runtimeId)?.shared, false);
    assert.equal(runtimeSeen(beas, first.runtimeId), null);
  });
}

test("a computer whose link is revoked leaves a newer connection at its address alone", async () => {
  const team = await startRemoteTeam(files);
  const computer = await pairComputer(team);
  const saved = await loadConnection(computer.home, team.url);
  assert.ok(saved !== null);
  const newer = { ...saved, token: "n".repeat(43) };
  await saveConnection(computer.home, newer);
  const tab = await teamTab(team, team.ownerCookie);
  tab.send({
    type: "runtime.forget",
    runtimeId: computer.connection.runtimeId,
  });
  assert.equal(await computer.ended, "revoked");
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.deepEqual(await loadConnection(computer.home, team.url), newer);
});
