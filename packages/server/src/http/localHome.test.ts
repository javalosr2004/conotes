import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  localCodeRefusalSchema,
  localKeyAnswerSchema,
  localLinkAnswerSchema,
} from "@conotes/protocol";
import type { HomeView } from "@conotes/protocol";
import { claimLocalKey } from "../testing/localKey";
import { openLocalTab, openTab } from "../testing/socketTab";
import { makeWorkspace } from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";
import { ApiRefusal } from "./apiMessages";
import { startServer } from "./startServer";
import type { LocalHome } from "./startServer";

const appKey = "home-test-key-0123456789";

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
      return Promise.resolve({ workspaceId: garden.id });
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
    configureServer: (request) => {
      calls.push(`configure ${request.server}`);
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
    key: appKey,
    command: "conotes",
    home,
  });
  after(async () => {
    await server.close();
    await garden.close();
    await kitchen.close();
  });
  const key = await claimLocalKey(server.openLink("/"));
  const post = (path: string, body: unknown, headers = {}) =>
    fetch(`${server.url}${path}`, {
      method: "POST",
      headers: {
        "X-CoNotes-Key": key,
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
    });
  return { server, key, post, calls, garden, kitchen, view };
}

test("the home answers only a browser holding the key", async () => {
  const { server, key, view } = await setUp();
  const session = await fetch(`${server.url}/api/session`);
  assert.deepEqual(await session.json(), {
    kind: "local",
    command: "conotes",
  });
  assert.equal((await fetch(`${server.url}/api/home`)).status, 401);
  const home = await fetch(`${server.url}/api/home`, {
    headers: { "X-CoNotes-Key": key },
  });
  assert.deepEqual(await home.json(), view);
  const cookie = await fetch(`${server.url}/api/home`, {
    headers: { Cookie: `conotes_key=${key}` },
  });
  assert.equal(cookie.status, 401);
});

test("an open code gives the key once, only to this app's page, and expires", async (context) => {
  const { server } = await setUp();
  const claim = (code: string, origin: string | null) =>
    fetch(`${server.url}/api/local/key`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(origin === null ? {} : { Origin: origin }),
      },
      body: JSON.stringify({ code }),
    });
  const codeOf = (link: string) => new URL(link).hash.slice("#open=".length);
  const link = server.openLink("/w/somewhere");
  assert.match(
    link,
    /^http:\/\/127\.0\.0\.1:\d+\/w\/somewhere#open=[\w-]{32}$/,
  );
  assert.doesNotMatch(link, /[?]/);
  const code = codeOf(link);
  assert.equal((await claim(code, "https://evil.example")).status, 403);
  assert.equal((await claim(code, null)).status, 401);
  const first = await claim(code, server.url);
  assert.equal(first.status, 200);
  const { key } = localKeyAnswerSchema.parse(await first.json());
  const used = await claim(code, server.url);
  assert.equal(used.status, 200);
  assert.deepEqual(localCodeRefusalSchema.parse(await used.json()), {
    refused:
      "This link was used or is too old. Run conotes open for a new one.",
  });
  assert.notEqual(codeOf(server.openLink("/")), code);
  const again = localKeyAnswerSchema.parse(
    await (await claim(codeOf(server.openLink("/")), server.url)).json(),
  );
  assert.equal(again.key, key);
  context.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const late = codeOf(server.openLink("/"));
  context.mock.timers.tick(10 * 60_000 + 1);
  assert.ok(
    "refused" in
      localCodeRefusalSchema.parse(
        await (await claim(late, server.url)).json(),
      ),
  );
});

test("a new link comes only to whoever holds the key, to the home or to one workspace", async () => {
  const { server, key, garden } = await setUp();
  const asked = (headers: Record<string, string>, body: unknown = {}) =>
    fetch(`${server.url}/api/local/link`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  assert.equal((await asked({})).status, 401);
  const answer = await asked({ "X-CoNotes-Key": key });
  const { link } = localLinkAnswerSchema.parse(await answer.json());
  assert.match(link, /:\d+\/#open=/);
  assert.equal(await claimLocalKey(link), key);
  const toGarden = localLinkAnswerSchema.parse(
    await (
      await asked({ "X-CoNotes-Key": key }, { workspaceId: garden.id })
    ).json(),
  );
  assert.match(toGarden.link, new RegExp(`/w/${garden.id}#open=`));
});

test("one local server serves every workspace by id, over the socket and /files", async () => {
  const { server, key, garden, kitchen } = await setUp();
  const tab = await openLocalTab(server.url, key);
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
  const [gardenFiles, kitchenFiles] = listed.workspaces.map(
    (item) => `${server.url}${item.filesRoot}`,
  );
  assert.match(
    gardenFiles ?? "",
    new RegExp(`/files/${garden.id}/[\\w-]{43}/$`),
  );
  const file = await fetch(`${gardenFiles}Garden/beds.txt`);
  assert.equal(await file.text(), "4");
  const elsewhere = await fetch(`${kitchenFiles}Garden/beds.txt`);
  assert.equal(elsewhere.status, 404);
  const capability = gardenFiles?.split("/").at(-2) ?? "";
  const swapped = await fetch(
    `${server.url}/files/${kitchen.id}/${capability}/Kitchen.md`,
  );
  assert.equal(swapped.status, 404);
  for (const path of [
    `/files/${garden.id}/Garden.md`,
    `/files/${garden.id}/${"a".repeat(43)}/Garden.md`,
    `/files/9b2f7c0e-3d4a-4f6b-8a1c-2e5d7f9a0b11/${capability}/Garden.md`,
  ]) {
    assert.equal((await fetch(`${server.url}${path}`)).status, 404);
  }
});

test("the socket takes the key as its first message, from this app's pages only", async () => {
  const { server, key } = await setUp();
  const wrong = await openLocalTab(server.url, "x".repeat(32));
  assert.equal(await wrong.closed, 4003);
  assert.deepEqual(wrong.messages, []);
  const foreign = openLocalTab(server.url, key, "https://evil.example");
  await assert.rejects(foreign, /401/);
  const silent = await openTab(server.url, null);
  silent.send({
    v: 1,
    type: "workspace.join",
    workspaceId: "x",
    clientId: "t",
  });
  assert.equal(await silent.closed, 4003);
  const own = await openLocalTab(server.url, key, server.url);
  assert.equal((await own.next("workspaces.listed")).type, "workspaces.listed");
  own.close();
});

test("home requests reach the home, and open tabs hear the new list first", async () => {
  const { server, key, post, calls, kitchen } = await setUp();
  const tab = await openLocalTab(server.url, key);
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
  const places = await post("/api/home/places", {
    server: "local",
    workspaceId: kitchen.id,
    chatId: null,
    pages: [],
    change: null,
  });
  assert.deepEqual(await places.json(), {
    kind: "failed",
    message: "No places here",
  });
  assert.deepEqual(calls, [
    "create Notes in /Users/ana/CoNotes",
    "create Taken in /Users/ana",
    "open /Users/ana/notes",
    `forget ${kitchen.id}`,
    "join https://team.example",
    "leave https://team.example",
    `places of ${kitchen.id}`,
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
