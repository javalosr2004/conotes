import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { pairingPreviewSchema } from "@conotes/protocol";
import type { JoinedServer } from "@conotes/protocol";
import { loadConnections } from "@conotes/runtime";
import { eventually, member, startRemoteTeam } from "./testing/remoteTeam";
import type { RemoteTeam } from "./testing/remoteTeam";
import { serverIn, startHome } from "./testing/teamHome";
import type { Home } from "./testing/teamHome";

async function offeredTo(team: RemoteTeam, code: string) {
  const reply = await team.call(
    "/api/pairing/preview",
    { code },
    team.ownerCookie,
  );
  return pairingPreviewSchema.parse(reply.body);
}

async function approveAll(
  team: RemoteTeam,
  home: Home,
  names: string[],
): Promise<string[]> {
  const asked = await home.post("/api/home/servers", {
    server: team.url,
    mode: "remote",
  });
  assert.equal(asked.status, 200);
  const approving = await serverIn(home, "approving");
  if (approving.state !== "approving") throw new Error("not approving");
  const offered = await offeredTo(team, approving.code);
  assert.equal(offered.several, true);
  const chosen = offered.workspaces.filter(({ name }) => names.includes(name));
  const reply = await team.call(
    "/api/pairing/approve",
    { code: approving.code, workspaceIds: chosen.map(({ id }) => id) },
    team.ownerCookie,
  );
  assert.equal(reply.status, 200);
  return offered.workspaces.map(({ name }) => name);
}

type Joined = Extract<JoinedServer, { state: "joined" }>;

async function online(home: Home, count: number): Promise<Joined[]> {
  let joined: Joined[] = [];
  await eventually(
    async () => {
      const { servers } = await home.view();
      joined = servers.filter((server) => server.state === "joined");
      return (
        servers.length === count &&
        joined.length === count &&
        joined.every((server) => server.online)
      );
    },
    `${String(count)} workspaces online`,
  );
  return joined;
}

test("one approval connects several workspaces, and joining again offers only the rest", async () => {
  const team = await startRemoteTeam({ "Plan.md": "# Plan\n" });
  for (const name of ["Studio", "Garden"]) {
    await team.call("/api/workspaces", { name }, team.ownerCookie);
  }
  const home = await startHome(team);
  const everything = await approveAll(team, home, ["Team notes", "Studio"]);
  for (const name of ["Team notes", "Studio", "Garden"]) {
    assert.ok(everything.includes(name), name);
  }
  const two = await online(home, 2);
  assert.equal(new Set(two.map((server) => server.address)).size, 2);

  const saved = Object.values(await loadConnections(home.home));
  const folders = saved.map((connection) => connection.folder ?? "");
  assert.equal(new Set(folders).size, 2);
  const copy = saved.find(
    ({ workspaceId }) => workspaceId === team.workspaceId,
  );
  await eventually(
    async () =>
      (await readFile(join(copy?.folder ?? "", "Plan.md"), "utf8").catch(
        () => "",
      )) === "# Plan\n",
    "the first workspace's page in its own folder",
  );

  const rest = await approveAll(team, home, ["Garden"]);
  assert.equal(rest.includes("Team notes"), false);
  assert.equal(rest.includes("Garden"), true);
  const three = await online(home, 3);
  const garden = three.find((server) => server.workspaceName === "Garden");
  await home.post("/api/home/servers/leave", { server: garden?.address });
  const left = await online(home, 2);
  assert.deepEqual(left.map((server) => server.workspaceName).sort(), [
    "Studio",
    "Team notes",
  ]);
});

test("pressing Join twice asks for one approval", async () => {
  const team = await startRemoteTeam({});
  const home = await startHome(team);
  const join = () =>
    home.post("/api/home/servers", { server: team.url, mode: "remote" });
  const answers = await Promise.all([join(), join()]);
  assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 409]);
  assert.equal(home.opened.length, 1);
  assert.equal((await home.view()).servers.length, 1);
});

test("a workspace this computer already has is not connected twice", async () => {
  const team = await startRemoteTeam({});
  const home = await startHome(team);
  await approveAll(team, home, ["Team notes"]);
  await online(home, 1);
  await home.post("/api/home/servers", { server: team.url, mode: "remote" });
  const approving = await serverIn(home, "approving");
  if (approving.state !== "approving") throw new Error("not approving");
  const again = await team.call(
    "/api/pairing/approve",
    { code: approving.code, workspaceIds: [team.workspaceId] },
    team.ownerCookie,
  );
  assert.equal(again.status, 400);
});

test("cancelling a second approval leaves the connected workspace alone", async () => {
  const team = await startRemoteTeam({});
  const home = await startHome(team);
  await approveAll(team, home, ["Team notes"]);
  await online(home, 1);
  await home.post("/api/home/servers", { server: team.url, mode: "remote" });
  const approving = await serverIn(home, "approving");
  await home.post("/api/home/servers/leave", { server: approving.address });
  await online(home, 1);
});

test("an approval with a workspace the person cannot open connects none of them", async () => {
  const team = await startRemoteTeam({});
  const other = await team.call(
    "/api/workspaces",
    { name: "Ana's own" },
    team.ownerCookie,
  );
  const bea = await member(team, "editor", "Bea");
  const home = await startHome(team);
  await home.post("/api/home/servers", { server: team.url, mode: "remote" });
  const approving = await serverIn(home, "approving");
  if (approving.state !== "approving") throw new Error("not approving");
  const approve = (workspaceIds: string[]) =>
    team.call(
      "/api/pairing/approve",
      { code: approving.code, workspaceIds },
      bea.cookie,
    );
  const both = [team.workspaceId, String(other.body.workspaceId)];
  assert.equal((await approve(both)).status, 403);
  assert.equal((await approve([])).status, 400);
  assert.equal((await home.view()).servers[0]?.state, "approving");
  assert.equal((await approve([team.workspaceId])).status, 200);
  await online(home, 1);
});

test("a computer on an older version still connects exactly one workspace", async () => {
  const team = await startRemoteTeam({});
  const other = await team.call(
    "/api/workspaces",
    { name: "Garden" },
    team.ownerCookie,
  );
  const publicKey = Buffer.from("an older computer's key").toString("base64");
  const started = await team.call("/api/pairing", {
    name: "Laptop",
    publicKey,
  });
  const code = String(started.body.code);
  assert.equal((await offeredTo(team, code)).several, false);
  const approve = (workspaceIds: string[]) =>
    team.call("/api/pairing/approve", { code, workspaceIds }, team.ownerCookie);
  const both = [team.workspaceId, String(other.body.workspaceId)];
  assert.equal((await approve(both)).status, 400);
  assert.equal((await approve([team.workspaceId])).status, 200);
  const state = await team.call("/api/pairing/state", {
    token: started.body.pairingId,
  });
  assert.equal(state.body.state, "approved");
  assert.equal(state.body.workspaceId, team.workspaceId);
});
