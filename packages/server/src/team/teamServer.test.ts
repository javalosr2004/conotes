import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { sessionLifetime } from "../store/accounts";
import { startTeamServer } from "./teamServer";
import { openTab } from "../testing/socketTab";
import { pageIdAt } from "../testing/testClient";
import {
  joinedTab,
  owner,
  setupCodeOf,
  signUpOwner,
  startTestTeam,
  teamspace,
} from "../testing/testTeam";

test("first run takes the setup code once and then signs the owner in", async () => {
  const team = await startTestTeam();
  assert.match(team.server.setupLink ?? "", /\/setup#[\w-]{5}(-[\w-]{5}){3}$/);
  assert.deepEqual((await team.call("/api/session")).body, {
    kind: "signed-out",
    setupNeeded: true,
  });
  const wrong = await team.call("/api/setup", { ...owner, code: "nope" });
  assert.equal(wrong.status, 403);
  assert.equal(wrong.body.code, "forbidden");
  const done = await team.call("/api/setup", {
    ...owner,
    code: setupCodeOf(team),
  });
  assert.equal(done.status, 200);
  assert.equal(done.body.kind, "user");
  assert.match(
    done.setCookie ?? "",
    /^conotes_session=[\w-]{43}; HttpOnly; SameSite=Lax; Path=\/; Max-Age=2592000$/,
  );
  const again = await team.call("/api/setup", {
    ...owner,
    email: "eve@example.com",
    code: setupCodeOf(team),
  });
  assert.equal(again.status, 403);
  const session = await team.call("/api/session", undefined, done.cookie);
  assert.deepEqual(session.body.kind, "user");
  assert.deepEqual((await team.call("/api/session")).body, {
    kind: "signed-out",
    setupNeeded: false,
  });
  const database = await readFile(join(team.data, "conotes.db"));
  assert.equal(database.includes(setupCodeOf(team)), false);
  assert.equal((await stat(join(team.data, "secret"))).mode & 0o777, 0o600);
});

test("the owner's private workspace starts on a welcome page, and setup is announced once", async () => {
  const announced: { name: string; email: string }[] = [];
  const team = await startTestTeam({
    onOwnerSetUp: (person) => announced.push(person),
  });
  const done = await team.call("/api/setup", {
    ...owner,
    code: setupCodeOf(team),
  });
  assert.equal(done.status, 200);
  assert.deepEqual(announced, [{ name: owner.name, email: owner.email }]);
  const user = team.server.store.accounts.signInDetails(owner.email)?.user;
  assert.ok(user);
  const own = team.server.store.workspaces
    .of(user.id)
    .find((workspace) => workspace.private);
  assert.ok(own);
  const welcome = await readFile(
    join(team.data, "workspaces", own.id, "Welcome.md"),
    "utf8",
  );
  assert.match(welcome, /New teamspace/);
  assert.match(welcome, /Connect a computer/);
  assert.ok(pageIdAt(await team.server.workspace(own.id), "Welcome.md"));
});

test("a new teamspace starts on a page that says how to invite people", async () => {
  const team = await startTestTeam();
  const cookie = await signUpOwner(team);
  const id = await teamspace(team, cookie, {});
  const welcome = await readFile(
    join(team.data, "workspaces", id, "Welcome.md"),
    "utf8",
  );
  assert.match(welcome, /Invite people/);
  assert.ok(pageIdAt(await team.server.workspace(id), "Welcome.md"));
});

test("a setup code given by the host works like a printed one", async () => {
  const team = await startTestTeam({ setupCode: "from-the-dashboard-42" });
  assert.match(team.server.setupLink ?? "", /#from-the-dashboard-42$/);
  const done = await team.call("/api/setup", {
    ...owner,
    code: "from-the-dashboard-42",
  });
  assert.equal(done.status, 200);
});

test("setup and sign-in are rate-limited", async () => {
  const team = await startTestTeam();
  const setups = [];
  for (let attempt = 0; attempt < 11; attempt += 1) {
    setups.push(
      (await team.call("/api/setup", { ...owner, code: "x" })).status,
    );
  }
  assert.deepEqual(setups.slice(-2), [403, 429]);
  const signIns = [];
  for (let attempt = 0; attempt < 11; attempt += 1) {
    signIns.push(
      (
        await team.call("/api/sign-in", {
          email: owner.email,
          password: "wrong password",
        })
      ).status,
    );
  }
  assert.deepEqual(signIns.slice(-2), [401, 429]);
});

test("sign-in starts a session whose token is never stored, and sign-out ends it", async () => {
  const team = await startTestTeam();
  await signUpOwner(team);
  const wrong = await team.call("/api/sign-in", {
    email: owner.email,
    password: "not my password",
  });
  assert.deepEqual([wrong.status, wrong.body.code], [401, "wrong-password"]);
  const unknown = await team.call("/api/sign-in", {
    email: "nobody@example.com",
    password: owner.password,
  });
  assert.equal(unknown.body.message, wrong.body.message);
  const signedIn = await team.call("/api/sign-in", {
    email: "ANA@example.com",
    password: owner.password,
  });
  assert.equal(signedIn.status, 200);
  const cookie = signedIn.cookie ?? "";
  const token = cookie.split("=")[1] ?? "";
  const bytes = Buffer.concat(
    await Promise.all(
      ["conotes.db", "conotes.db-wal"].map((name) =>
        readFile(join(team.data, name)).catch(() => Buffer.alloc(0)),
      ),
    ),
  );
  assert.equal(bytes.includes(token), false);
  const tab = await openTab(team.url, cookie);
  assert.equal((await tab.next("workspaces.listed")).workspaces.length, 1);
  const out = await team.call("/api/sign-out", {}, cookie);
  assert.match(out.setCookie ?? "", /Max-Age=0/);
  assert.equal(await tab.closed, 4003);
  assert.equal(
    (await team.call("/api/session", undefined, cookie)).body.kind,
    "signed-out",
  );
  await assert.rejects(openTab(team.url, cookie), /401/);
});

test("sockets need a live session from this site", async () => {
  const team = await startTestTeam();
  const cookie = await signUpOwner(team);
  await assert.rejects(openTab(team.url, null), /401/);
  await assert.rejects(openTab(team.url, "conotes_session=forged"), /401/);
  await assert.rejects(
    openTab(team.url, cookie, "https://evil.example"),
    /401/,
  );
  const tab = await openTab(team.url, cookie, team.url);
  assert.equal(
    (await tab.next("workspaces.listed")).workspaces[0]?.private,
    true,
  );
  team.clock.time += sessionLifetime;
  tab.send({ v: 1, type: "search.query", query: "late" });
  assert.equal(await tab.closed, 4003);
  await assert.rejects(openTab(team.url, cookie), /401/);
  assert.equal(
    (await team.call("/api/session", undefined, cookie)).body.kind,
    "signed-out",
  );
});

test("requests from another site are refused", async () => {
  const team = await startTestTeam();
  const response = await fetch(`${team.url}/api/sign-in`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://evil.example",
    },
    body: JSON.stringify({ email: owner.email, password: owner.password }),
  });
  assert.equal(response.status, 403);
  const form = await fetch(`${team.url}/api/sign-in`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "email=ana%40example.com&password=x",
  });
  assert.equal(form.status, 400);
});

test("workspace folders and files are readable only by the server's user", async () => {
  const team = await startTestTeam();
  const cookie = await signUpOwner(team);
  const workspaceId = await teamspace(team, cookie, {});
  const ana = await joinedTab(team, cookie, workspaceId, "ana");
  ana.send({
    v: 1,
    type: "page.create",
    pageId: randomUUID(),
    parent: null,
    title: "Plans",
  });
  await ana.next("tree.changed");
  const folder = join(team.data, "workspaces", workspaceId);
  const modeOf = async (path: string) => (await stat(path)).mode & 0o777;
  assert.equal(await modeOf(team.data), 0o700);
  assert.equal(await modeOf(join(team.data, "workspaces")), 0o700);
  assert.equal(await modeOf(folder), 0o700);
  assert.equal(await modeOf(join(folder, ".conotes")), 0o700);
  assert.equal(await modeOf(join(folder, "Plans.md")), 0o600);
  assert.equal(await modeOf(join(folder, ".conotes", "workspace.json")), 0o600);
});

test("the setup link names the public address, or localhost for a wildcard", async () => {
  const data = await mkdtemp(join(tmpdir(), "conotes-public-"));
  after(() => rm(data, { recursive: true, force: true }));
  const start = (host: string, publicUrl?: string) =>
    startTeamServer({
      dataFolder: join(data, host === "0.0.0.0" ? "wild" : "public"),
      webAppFolder: data,
      host,
      port: 0,
      setupCode: "public-code",
      publicUrl,
    });
  const published = await start("127.0.0.1", "https://notes.example.com/");
  assert.equal(
    published.setupLink,
    "https://notes.example.com/setup#public-code",
  );
  await published.close();
  const wild = await start("0.0.0.0");
  const port = new URL(wild.url).port;
  assert.equal(wild.setupLink, `http://localhost:${port}/setup#public-code`);
  await wild.close();
  await assert.rejects(start("127.0.0.1", "notes.example.com"), /origin/);
});
