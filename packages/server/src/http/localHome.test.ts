import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { HomeView } from "@conotes/protocol";
import { openTab } from "../testing/socketTab";
import { makeWorkspace } from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";
import { ApiRefusal } from "./apiMessages";
import { startServer } from "./startServer";
import type { LocalHome } from "./startServer";

const key = "home-test-key";

async function setUp() {
  const web = await mkdtemp(join(tmpdir(), "conotes-home-web-"));
  after(() => rm(web, { recursive: true, force: true }));
  await writeFile(join(web, "index.html"), "<!doctype html>");
  const garden = await WorkspaceHost.open(
    await makeWorkspace({ "Garden.md": "# Garden\n", "Garden/beds.txt": "4" }),
  );
  const kitchen = await WorkspaceHost.open(
    await makeWorkspace({ "Kitchen.md": "# Kitchen\n" }),
  );
  const hosts = new Map([
    [garden.id, garden],
    [kitchen.id, kitchen],
  ]);
  const calls: string[] = [];
  let listed = [garden, kitchen];
  const view: HomeView = {
    homeFolder: "/Users/ana",
    here: "/Users/ana",
    defaultLocation: "/Users/ana/CoNotes",
    suggestedName: "My notes",
    workspaces: [],
    servers: [],
  };
  const home: LocalHome = {
    workspaces: () =>
      listed.map(({ id, name }) => ({ id, name, private: true })),
    open: (workspaceId) => Promise.resolve(hosts.get(workspaceId) ?? null),
    view: () => Promise.resolve(view),
    createWorkspace: (request) => {
      calls.push(`create ${request.name} in ${request.location}`);
      if (request.name === "Taken") {
        return Promise.reject(
          new ApiRefusal("conflict", "That folder already holds files"),
        );
      }
      listed = [kitchen];
      return Promise.resolve(kitchen.id);
    },
    openFolder: (request) => {
      calls.push(`open ${request.folder}`);
      return Promise.resolve(garden.id);
    },
    forgetWorkspace: (workspaceId) => {
      calls.push(`forget ${workspaceId}`);
      return Promise.resolve();
    },
    listFolder: (request) =>
      Promise.resolve({
        kind: "failed",
        message: `Nothing at ${request.path ?? "home"}`,
      }),
    joinServer: (server) => {
      calls.push(`join ${server}`);
      return Promise.resolve();
    },
    leaveServer: (server) => {
      calls.push(`leave ${server}`);
      return Promise.resolve();
    },
    places: (request) => {
      calls.push(`places of ${request.workspaceId}`);
      return Promise.resolve({ kind: "failed", message: "No places here" });
    },
  };
  const server = await startServer({
    webAppFolder: web,
    host: "127.0.0.1",
    port: 0,
    key,
    home,
  });
  after(async () => {
    await server.close();
    await garden.close();
    await kitchen.close();
  });
  const link = await fetch(server.link, { redirect: "manual" });
  const cookie = link.headers.get("set-cookie")?.split(";")[0] ?? "";
  const post = (path: string, body: unknown, headers = {}) =>
    fetch(`${server.url}${path}`, {
      method: "POST",
      headers: {
        Cookie: cookie,
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
    });
  return { server, cookie, post, calls, garden, kitchen, view };
}

test("the home answers only a browser holding the key", async () => {
  const { server, cookie, view } = await setUp();
  const session = await fetch(`${server.url}/api/session`);
  assert.deepEqual(await session.json(), { kind: "local" });
  assert.equal((await fetch(`${server.url}/api/home`)).status, 401);
  const home = await fetch(`${server.url}/api/home`, {
    headers: { Cookie: cookie },
  });
  assert.deepEqual(await home.json(), view);
});

test("one local server serves every workspace by id, over the socket and /files", async () => {
  const { server, cookie, garden, kitchen } = await setUp();
  const tab = await openTab(server.url, cookie);
  const listed = await tab.next("workspaces.listed");
  assert.deepEqual(
    listed.workspaces.map((item) => item.id),
    [garden.id, kitchen.id],
  );
  tab.send({
    v: 1,
    type: "workspace.join",
    workspaceId: kitchen.id,
    clientId: "t",
  });
  const joined = await tab.next("workspace.joined");
  assert.equal(joined.workspaceId, kitchen.id);
  tab.close();
  const file = await fetch(`${server.url}/files/${garden.id}/Garden/beds.txt`, {
    headers: { Cookie: cookie },
  });
  assert.equal(await file.text(), "4");
  const elsewhere = await fetch(
    `${server.url}/files/${kitchen.id}/Garden/beds.txt`,
    { headers: { Cookie: cookie } },
  );
  assert.equal(elsewhere.status, 404);
  const unknown = await fetch(
    `${server.url}/files/9b2f7c0e-3d4a-4f6b-8a1c-2e5d7f9a0b11/Garden.md`,
    { headers: { Cookie: cookie } },
  );
  assert.equal(unknown.status, 404);
  const keyless = await fetch(`${server.url}/files/${garden.id}/Garden.md`);
  assert.equal(keyless.status, 401);
});

test("home requests reach the home, and open tabs hear the new list first", async () => {
  const { server, cookie, post, calls, kitchen } = await setUp();
  const tab = await openTab(server.url, cookie);
  await tab.next("workspaces.listed");
  const created = await post("/api/home/workspaces", {
    name: "Notes",
    location: "/Users/ana/CoNotes",
  });
  assert.deepEqual(await created.json(), { workspaceId: kitchen.id });
  const relisted = await tab.next("workspaces.listed");
  assert.deepEqual(
    relisted.workspaces.map((item) => item.id),
    [kitchen.id],
  );
  const taken = await post("/api/home/workspaces", {
    name: "Taken",
    location: "/Users/ana",
  });
  assert.equal(taken.status, 409);
  assert.deepEqual(await taken.json(), {
    code: "conflict",
    message: "That folder already holds files",
  });
  await post("/api/home/open", { folder: "/Users/ana/notes" });
  await post("/api/home/forget", { workspaceId: kitchen.id });
  await post("/api/home/servers", { server: "https://team.example" });
  await post("/api/home/servers/leave", { server: "https://team.example" });
  const folders = await post("/api/home/folders", {
    path: "/nowhere",
    hidden: false,
    files: false,
  });
  assert.deepEqual(await folders.json(), {
    kind: "failed",
    message: "Nothing at /nowhere",
  });
  assert.deepEqual(calls, [
    "create Notes in /Users/ana/CoNotes",
    "create Taken in /Users/ana",
    "open /Users/ana/notes",
    `forget ${kitchen.id}`,
    "join https://team.example",
    "leave https://team.example",
  ]);
  tab.close();
});

test("home requests from another site or without the key are refused", async () => {
  const { server, post, calls } = await setUp();
  const foreign = await post(
    "/api/home/open",
    { folder: "/Users/ana" },
    { Origin: "https://evil.example" },
  );
  assert.equal(foreign.status, 401);
  const keyless = await fetch(`${server.url}/api/home/open`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ folder: "/Users/ana" }),
  });
  assert.equal(keyless.status, 401);
  const malformed = await post("/api/home/open", { folder: "relative" });
  assert.equal(malformed.status, 400);
  assert.deepEqual(calls, []);
});
