import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { pairingStartedSchema } from "@conotes/protocol";
import { loadConnection } from "@conotes/runtime";
import { WebSocket } from "ws";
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
import { rawComputer } from "./testing/rawSocket";

const publicKey = "QUJDREVGR0hJSktMTU5PUA==";

async function startPairing(
  team: RemoteTeam,
): Promise<{ pairingId: string; code: string }> {
  const reply = await team.call("/api/pairing", { name: "Laptop", publicKey });
  return pairingStartedSchema.parse(reply.body);
}

function runtimeSocketStatus(team: RemoteTeam, token: string): Promise<number> {
  return new Promise((resolve) => {
    const socket = new WebSocket(`${team.url.replace("http", "ws")}/runtime`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    socket.on("unexpected-response", (_request, response) => {
      resolve(response.statusCode ?? 0);
      socket.terminate();
    });
    socket.on("open", () => {
      resolve(101);
      socket.close();
    });
    socket.on("error", () => undefined);
  });
}

test("a pairing code is approved once and hands its token over once", async () => {
  const team = await startRemoteTeam({ "Plan.md": "# Plan\n" });
  const started = await startPairing(team);
  const waiting = await team.call("/api/pairing/state", {
    token: started.pairingId,
  });
  assert.deepEqual(waiting.body, { state: "waiting" });
  const preview = await team.call(
    "/api/pairing/preview",
    { code: started.code },
    team.ownerCookie,
  );
  assert.equal(preview.body.name, "Laptop");
  assert.ok(
    JSON.stringify(preview.body.workspaces).includes(
      JSON.stringify({
        id: team.workspaceId,
        name: "Team notes",
        private: false,
        reconnects: null,
      }),
    ),
  );
  const approved = await approve(team, team.ownerCookie, started);
  assert.deepEqual(approved.body, { workspaceIds: [team.workspaceId] });
  const again = await approve(team, team.ownerCookie, started);
  assert.equal(again.status, 410);
  const state = await team.call("/api/pairing/state", {
    token: started.pairingId,
  });
  assert.equal(state.body.state, "approved");
  assert.equal(state.body.workspaceName, "Team notes");
  assert.equal(state.body.owner, "Ana");
  assert.equal(await runtimeSocketStatus(team, String(state.body.token)), 101);
  const twice = await team.call("/api/pairing/state", {
    token: started.pairingId,
  });
  assert.deepEqual(twice.body, { state: "expired" });
});

test("a pairing code expires after ten minutes", async () => {
  const team = await startRemoteTeam({});
  const started = await startPairing(team);
  team.clock.time += 10 * 60_000;
  const late = await approve(team, team.ownerCookie, started);
  assert.equal(late.status, 410);
  const state = await team.call("/api/pairing/state", {
    token: started.pairingId,
  });
  assert.deepEqual(state.body, { state: "expired" });
});

test("only a signed-in member of the workspace can approve a computer", async () => {
  const team = await startRemoteTeam({ "Plan.md": "# Plan\n" });
  const started = await startPairing(team);
  const anonymous = await approve(team, "conotes_session=nothing", started);
  assert.equal(anonymous.status, 401);
  const owner = await teamTab(team, team.ownerCookie);
  owner.send({
    type: "link.create",
    pageId: owner.pageId("Plan.md"),
    role: "editor",
  });
  const { linkId, token } = await owner.wait("link.created");
  const guest = await team.call("/api/links/join", {
    linkId,
    token,
    name: "Visitor",
  });
  const asGuest = await approve(team, guest.cookie ?? "", started);
  assert.equal(asGuest.status, 401);
  const other = await team.call(
    "/api/workspaces",
    { name: "Ana's own" },
    team.ownerCookie,
  );
  const bea = await member(team, "editor", "Bea");
  const elsewhere = await team.call(
    "/api/pairing/approve",
    { code: started.code, workspaceIds: [String(other.body.workspaceId)] },
    bea.cookie,
  );
  assert.equal(elsewhere.status, 403);
  const own = await approve(team, bea.cookie, started);
  assert.equal(own.status, 200);
});

test("starting pairings is rate limited", async () => {
  const team = await startRemoteTeam({});
  const statuses: number[] = [];
  for (let attempt = 0; attempt < 31; attempt += 1) {
    statuses.push(
      (await team.call("/api/pairing", { name: "Laptop", publicKey })).status,
    );
  }
  assert.deepEqual(new Set(statuses.slice(0, 30)), new Set([200]));
  assert.equal(statuses[30], 429);
});

test("a computer needs its token, and removing it closes its link for good", async () => {
  const team = await startRemoteTeam({ "Plan.md": "# Plan\n" });
  assert.equal(await runtimeSocketStatus(team, "x".repeat(43)), 401);
  const files = await fetch(`${team.url}/files/${team.workspaceId}/Plan.md`, {
    headers: { Authorization: `Bearer ${"x".repeat(43)}` },
  });
  assert.equal(files.status, 401);
  const computer = await pairComputer(team);
  const owner = await teamTab(team, team.ownerCookie);
  const runtimeId = computer.connection.runtimeId;
  await eventually(
    () => runtimeSeen(owner, runtimeId)?.online === true,
    "the computer online",
  );
  owner.send({ type: "runtime.forget", runtimeId });
  assert.equal(await computer.ended, "revoked");
  await eventually(
    async () => (await loadConnection(computer.home, team.url)) === null,
    "the connection forgotten",
  );
  assert.equal(await runtimeSocketStatus(team, computer.connection.token), 401);
  await eventually(
    () => runtimeSeen(owner, runtimeId) === null,
    "the computer gone from the list",
  );
});

test("a removed computer that keeps its socket open can no longer write, re-register or read", async () => {
  const team = await startRemoteTeam({ "notes.txt": "plain notes\n" });
  const { raw, runtimeId, hello } = await rawComputer(team);
  const owner = await teamTab(team, team.ownerCookie);
  await eventually(
    () => runtimeSeen(owner, runtimeId)?.online === true,
    "the raw computer online",
  );
  owner.send({ type: "runtime.forget", runtimeId });
  await eventually(() => raw.closeFrames > 0, "the server closing with 4003");
  assert.equal(team.server.store.runtimes.get(runtimeId), null);
  const fedBefore = raw.texts.length;
  raw.send({
    v: 1,
    type: "file.changed",
    path: "notes.txt",
    baseVersion: null,
    content: "written after removal\n",
  });
  hello();
  raw.send({ v: 1, type: "mirror.since", seq: 0, epoch: null });
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(
    await readFile(join(team.folder, "notes.txt"), "utf8"),
    "plain notes\n",
  );
  assert.equal(runtimeSeen(owner, runtimeId), null);
  assert.equal(raw.texts.length, fedBefore);
  const fresh = await teamTab(team, team.ownerCookie);
  await fresh.wait("runtimes.listed");
  assert.equal(runtimeSeen(fresh, runtimeId), null);
});
