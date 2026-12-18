import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { access, readdir, readFile } from "node:fs/promises";
import { request } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { movedWorkspaceSchema, sessionSchema } from "@conotes/protocol";
import { jobFileText, parseJobFile } from "../jobs/jobFiles";
import { owner, startTestTeam } from "../testing/testTeam";
import type { TestTeam } from "../testing/testTeam";

const publicKey = Buffer.from("a public key for tests").toString("base64");

async function signedIn(team: TestTeam): Promise<string> {
  const reply = await team.call("/api/setup", { ...owner, code: "code" });
  return reply.cookie ?? "";
}

async function startMove(
  team: TestTeam,
  cookie: string,
  moving: { id: string; name: string },
): Promise<string> {
  const started = await team.call("/api/pairing", {
    name: "MacBook",
    publicKey,
    moving,
  });
  const { code, pairingId } = started.body;
  const preview = await team.call("/api/pairing/preview", { code }, cookie);
  assert.equal(preview.body.moving, moving.name);
  const approved = await team.call(
    "/api/pairing/approve",
    { code, workspaceId: null },
    cookie,
  );
  assert.equal(approved.status, 200);
  const state = await team.call("/api/pairing/state", { token: pairingId });
  assert.equal(state.body.state, "moving");
  return String(state.body.token);
}

function put(
  team: TestTeam,
  token: string,
  path: string,
  body: string,
): Promise<Response> {
  return fetch(`${team.url}/api/move/files/${path}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}` },
    body,
  });
}

function finish(
  team: TestTeam,
  token: string,
  connect = false,
): Promise<Response> {
  return fetch(`${team.url}/api/move/finish`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ connect }),
  });
}

function at(team: TestTeam, id: string, ...path: string[]): string {
  return join(team.data, "workspaces", id, ...path);
}

test("a moved workspace belongs to whoever approved it, whatever its files claim", async () => {
  const team = await startTestTeam({ setupCode: "code" });
  const cookie = await signedIn(team);
  const session = await team.call("/api/session", undefined, cookie);
  const parsed = sessionSchema.parse(session.body);
  if (parsed.kind !== "user") throw new Error("Not signed in");
  const { user } = parsed;
  const id = randomUUID();
  const chatId = randomUUID();
  const pageId = randomUUID();
  const token = await startMove(team, cookie, { id, name: "Garden" });
  const at0 = "2026-01-01T00:00:00.000Z";
  const job = jobFileText({
    id: randomUUID(),
    name: "Digest",
    owner: "someone-else",
    chatId,
    prompt: "Write the digest",
    schedule: null,
    paused: true,
    webhook: null,
    since: at0,
  });
  const thread = {
    id: randomUUID(),
    anchor: { quote: "Beds", before: "", after: "" },
    resolved: false,
    comments: [
      {
        id: randomUUID(),
        author: { kind: "person", userId: "someone-else", name: "Mallory" },
        body: "Water these",
        createdAt: at0,
      },
    ],
  };
  const files: Record<string, string> = {
    "Beds.md": `---\nid: ${pageId}\n---\n\nBeds\n`,
    "Sub%20folder/notes.txt": "notes",
    ".conotes/key": "their key",
    ".conotes/surprise.json": "{}",
    ".conotes/jobs/Digest.md": job,
    [`.conotes/threads/${pageId}.json`]: JSON.stringify({ threads: [thread] }),
    [`.conotes/chats/${chatId}.jsonl`]: `${JSON.stringify({
      type: "chat.created",
      at: at0,
      title: "Plans",
      owner: "someone-else",
      agent: { runtimeId: "theirs", agent: "claude-code" },
    })}\n`,
  };
  for (const [path, body] of Object.entries(files)) {
    assert.equal((await put(team, token, path, body)).status, 200, path);
  }
  assert.equal(team.server.store.workspaces.get(id), null);
  const done = movedWorkspaceSchema.parse(
    await (await finish(team, token, true)).json(),
  );
  assert.equal(done.workspaceId, id);
  assert.equal(team.server.store.workspaces.role(id, user.id), "owner");
  assert.equal(
    await readFile(at(team, id, "Sub folder/notes.txt"), "utf8"),
    "notes",
  );
  const state = (...path: string[]) =>
    readFile(at(team, id, ".conotes", ...path), "utf8");
  const moved = parseJobFile("Digest", await state("jobs", "Digest.md"));
  assert.equal(moved?.owner, user.id);
  assert.equal(moved.prompt.trim(), "Write the digest");
  const threads = await state("threads", `${pageId}.json`);
  assert.match(threads, new RegExp(user.id));
  assert.match(threads, /Water these/);
  assert.doesNotMatch(threads, /Mallory|someone-else/);
  const chat = await state("chats", `${chatId}.jsonl`);
  assert.doesNotMatch(chat, /someone-else|theirs/);
  assert.match(chat, new RegExp(done.computer?.runtimeId ?? "none"));
  await assert.rejects(access(at(team, id, ".conotes", "surprise.json")));
  assert.notEqual(await state("key").catch(() => ""), "their key");
  const repeated = await finish(team, token, true);
  assert.deepEqual(movedWorkspaceSchema.parse(await repeated.json()), done);
  assert.equal((await put(team, token, "late.md", "x")).status, 409);
});

test("a move cannot finish while a file is still arriving", async () => {
  const team = await startTestTeam({ setupCode: "code" });
  const cookie = await signedIn(team);
  const moving = { id: randomUUID(), name: "Garden" };
  const token = await startMove(team, cookie, moving);
  const slow = request(`${team.url}/api/move/files/Beds.md`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}` },
  });
  const answered = new Promise((done) => slow.once("response", done));
  slow.write("Tulips");
  const staged = join(team.data, "moving");
  while ((await readdir(staged).catch(() => [])).length === 0) {
    await new Promise((wait) => setTimeout(wait, 5));
  }
  assert.equal((await finish(team, token)).status, 409);
  assert.equal(team.server.store.workspaces.get(moving.id), null);
  slow.end(" and roses\n");
  await answered;
  assert.equal((await finish(team, token)).status, 200);
  assert.equal(
    await readFile(at(team, moving.id, "Beds.md"), "utf8"),
    "Tulips and roses\n",
  );
});

test("one person can move two workspaces at once", async () => {
  const team = await startTestTeam({ setupCode: "code" });
  const cookie = await signedIn(team);
  const moves = [
    { id: randomUUID(), name: "Garden" },
    { id: randomUUID(), name: "Kitchen" },
  ];
  const tokens: string[] = [];
  for (const moving of moves) {
    tokens.push(await startMove(team, cookie, moving));
  }
  for (const token of tokens) {
    assert.equal((await put(team, token, "A.md", "A\n")).status, 200);
    assert.equal((await finish(team, token)).status, 200);
  }
  for (const { id } of moves) {
    assert.notEqual(team.server.store.workspaces.get(id), null);
  }
});

test("a move takes files only inside its own folder, and only with its token", async () => {
  const team = await startTestTeam({ setupCode: "code" });
  const cookie = await signedIn(team);
  const moving = { id: randomUUID(), name: "Garden" };
  const token = await startMove(team, cookie, moving);
  for (const path of ["%2E%2E%2Fescaped.md", "a%2F..%2F..%2Fb.md", "%2Fetc"]) {
    assert.equal((await put(team, token, path, "x")).status, 400, path);
  }
  assert.equal((await put(team, "x".repeat(43), "a.md", "x")).status, 401);
  assert.equal((await finish(team, "x".repeat(43))).status, 401);
  assert.equal((await readdir(team.data)).includes("moving"), false);
});

test("a workspace moves to a server once, and a taken name gets a number", async () => {
  const team = await startTestTeam({ setupCode: "code" });
  const cookie = await signedIn(team);
  await team.call("/api/workspaces", { name: "Garden" }, cookie);
  const moving = { id: randomUUID(), name: "Garden" };
  const token = await startMove(team, cookie, moving);
  await put(team, token, "Beds.md", "Beds\n");
  const done = movedWorkspaceSchema.parse(
    await (await finish(team, token)).json(),
  );
  assert.equal(done.workspaceName, "Garden 2");
  assert.equal(done.computer, null);
  const again = await team.call("/api/pairing", {
    name: "MacBook",
    publicKey,
    moving,
  });
  const refused = await team.call(
    "/api/pairing/approve",
    { code: again.body.code, workspaceId: null },
    cookie,
  );
  assert.equal(refused.status, 409);
  assert.equal(
    await readFile(at(team, moving.id, "Beds.md"), "utf8"),
    "Beds\n",
  );
});

test("a workspace from a newer CoNotes is refused and leaves nothing behind", async () => {
  const team = await startTestTeam({ setupCode: "code" });
  const cookie = await signedIn(team);
  const moving = { id: randomUUID(), name: "Garden" };
  const token = await startMove(team, cookie, moving);
  await put(
    team,
    token,
    ".conotes/workspace.json",
    JSON.stringify({ ...moving, formatVersion: 99 }),
  );
  const refused = await finish(team, token);
  assert.equal(refused.status, 400);
  assert.match(await refused.text(), /older CoNotes/);
  assert.equal(team.server.store.workspaces.get(moving.id), null);
  assert.deepEqual(await readdir(join(team.data, "moving")), []);
});
