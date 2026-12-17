import assert from "node:assert/strict";
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  folderAnswerSchema,
  homeViewSchema,
  placesAnswerSchema,
  workspacesFileSchema,
} from "@conotes/protocol";
import type { HomeView } from "@conotes/protocol";
import { sourceToolBridge } from "@conotes/runtime";
import type { WebSocket } from "ws";
import { startLocalApp } from "./home/localApp";
import type { LocalApp } from "./home/localApp";
import { workspaceAt } from "./home/workspaceFolders";
import { Tab } from "./testing/agentTabs";

interface Place {
  root: string;
  home: string;
  here: string;
  web: string;
}

async function place(): Promise<Place> {
  const root = await realpath(await mkdtemp(join(tmpdir(), "conotes-home-")));
  after(() => rm(root, { recursive: true, force: true }));
  const home = join(root, "home");
  const here = join(home, "Projects", "here");
  const web = join(root, "web");
  await mkdir(here, { recursive: true });
  await mkdir(web);
  await writeFile(join(web, "index.html"), "<!doctype html>");
  return { root, home, here, web };
}

interface Opened {
  app: LocalApp;
  cookie: string;
  view: () => Promise<HomeView>;
  post: (path: string, body: unknown) => Promise<Response>;
  created: (body: unknown) => Promise<string>;
}

async function open(where: Place, folder?: string): Promise<Opened> {
  const app = await startLocalApp({
    port: 0,
    home: where.home,
    here: where.here,
    webAppFolder: where.web,
    toolBridge: sourceToolBridge(),
    hostOptions: { saveDelayMs: 20 },
    ...(folder === undefined ? {} : { folder }),
  });
  after(() => app.close());
  const link = await fetch(app.link, { redirect: "manual" });
  const cookie = link.headers.get("set-cookie")?.split(";")[0] ?? "";
  const post = (path: string, body: unknown): Promise<Response> =>
    fetch(`${app.url}${path}`, {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  return {
    app,
    cookie,
    post,
    view: async () =>
      homeViewSchema.parse(
        await (
          await fetch(`${app.url}/api/home`, { headers: { Cookie: cookie } })
        ).json(),
      ),
    created: async (body) => {
      const response = await post("/api/home/workspaces", body);
      const json: unknown = await response.json();
      assert.equal(response.status, 200, JSON.stringify(json));
      assert.ok(typeof json === "object" && json !== null);
      return String("workspaceId" in json ? json.workspaceId : "");
    },
  };
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

test("a first run shows an empty home, suggests a name and a place, and turns no folder into a workspace", async () => {
  const where = await place();
  const { view, app } = await open(where);
  assert.deepEqual(await view(), {
    homeFolder: where.home,
    here: where.here,
    defaultLocation: join(where.home, "CoNotes"),
    suggestedName: "My notes",
    workspaces: [],
    servers: [],
  });
  assert.equal(new URL(app.link).pathname, "/");
  assert.equal(await exists(join(where.here, ".conotes")), false);
  const key = join(where.home, ".conotes", "browser-key");
  assert.equal((await stat(key)).mode & 0o777, 0o600);
});

test("a new workspace gets its folder and a welcome page, and is remembered across restarts", async () => {
  const where = await place();
  const first = await open(where);
  const workspaceId = await first.created({
    name: "My notes",
    location: join(where.home, "CoNotes"),
  });
  const folder = join(where.home, "CoNotes", "My notes");
  assert.match(await readFile(join(folder, "Welcome.md"), "utf8"), /\S/);
  const listPath = join(where.home, ".conotes", "workspaces.json");
  assert.equal((await stat(listPath)).mode & 0o777, 0o600);
  const list = workspacesFileSchema.parse(
    JSON.parse(await readFile(listPath, "utf8")),
  );
  assert.deepEqual(
    list.workspaces.map((item) => [item.id, item.name, item.folder]),
    [[workspaceId, "My notes", folder]],
  );
  const seen = await first.view();
  assert.equal(seen.suggestedName, "My notes 2");
  assert.deepEqual(seen.workspaces, [
    { id: workspaceId, name: "My notes", folder, missing: false },
  ]);
  await first.app.close();

  const again = await open(where);
  const sockets = new Set<WebSocket>();
  const tab = Tab.connect(again.app.url, again.cookie, sockets);
  const listed = await tab.wait("workspaces.listed");
  assert.deepEqual(
    listed.workspaces.map((item) => item.id),
    [workspaceId],
  );
  await tab.join(workspaceId);
  const joined = await tab.wait("workspace.joined");
  assert.deepEqual(
    joined.tree.map((entry) => entry.title),
    ["Welcome"],
  );
  for (const socket of sockets) socket.terminate();
});

test("a workspace is created here or in a chosen folder, never over a folder that holds files", async () => {
  const where = await place();
  const { created, post, view } = await open(where);
  await created({ name: "Ideas", location: where.here });
  assert.ok(await exists(join(where.here, "Ideas", "Welcome.md")));
  await mkdir(join(where.home, "Taken"));
  await writeFile(join(where.home, "Taken", "notes.txt"), "mine");
  const taken = await post("/api/home/workspaces", {
    name: "Taken",
    location: where.home,
  });
  assert.equal(taken.status, 409);
  await mkdir(join(where.home, "Empty"));
  await created({ name: "Empty", location: where.home });
  const nowhere = await post("/api/home/workspaces", {
    name: "Lost",
    location: join(where.home, "nowhere"),
  });
  assert.equal(nowhere.status, 404);
  assert.deepEqual(
    (await view()).workspaces.map((item) => item.name),
    ["Empty", "Ideas"],
  );
});

test("an existing folder of notes opens as a workspace, but never the whole home folder", async () => {
  const where = await place();
  const { post, view } = await open(where);
  const notes = join(where.home, "Documents", "notes");
  await mkdir(notes, { recursive: true });
  await writeFile(join(notes, "Plan.md"), "First\n");
  const opened = await post("/api/home/open", { folder: notes });
  assert.equal(opened.status, 200);
  assert.equal(await readFile(join(notes, "Plan.md"), "utf8"), "First\n");
  const again = await post("/api/home/open", { folder: notes });
  assert.deepEqual(await again.json(), await opened.json());
  assert.equal((await view()).workspaces.length, 1);
  for (const folder of [where.home, "/", join(notes, "Plan.md")]) {
    const refused = await post("/api/home/open", { folder });
    assert.notEqual(refused.status, 200, folder);
  }
  assert.equal(
    await exists(join(where.home, ".conotes", "workspace.json")),
    false,
  );
});

test("a workspace whose folder is gone shows as missing until it is removed from the list", async () => {
  const where = await place();
  const { app, cookie, created, post, view } = await open(where);
  const workspaceId = await created({ name: "Gone", location: where.here });
  await created({ name: "Kept", location: where.here });
  await rm(join(where.here, "Gone"), { recursive: true });
  assert.deepEqual(
    (await view()).workspaces.map((item) => [item.name, item.missing]),
    [
      ["Kept", false],
      ["Gone", true],
    ],
  );
  const sockets = new Set<WebSocket>();
  const tab = Tab.connect(app.url, cookie, sockets);
  const listed = await tab.wait("workspaces.listed");
  assert.deepEqual(
    listed.workspaces.map((item) => item.name),
    ["Kept"],
  );
  for (const socket of sockets) socket.terminate();
  await post("/api/home/forget", { workspaceId });
  assert.deepEqual(
    (await view()).workspaces.map((item) => item.name),
    ["Kept"],
  );
});

test("the home lists folders on this computer, starting in the home folder", async () => {
  const where = await place();
  const { post } = await open(where);
  const answer = folderAnswerSchema.parse(
    await (
      await post("/api/home/folders", {
        path: null,
        hidden: false,
        files: false,
      })
    ).json(),
  );
  if (answer.kind !== "listed") throw new Error(answer.message);
  assert.equal(answer.listing.path, where.home);
  assert.deepEqual(
    answer.listing.entries.map((entry) => entry.name),
    ["Projects"],
  );
});

test("a folder given at start opens directly and its link goes to it", async () => {
  const where = await place();
  const notes = join(where.home, "notes");
  await mkdir(notes);
  await writeFile(join(notes, "Plan.md"), "First\n");
  const { app, view } = await open(where, notes);
  const [listed] = (await view()).workspaces;
  assert.equal(listed?.folder, notes);
  assert.equal(new URL(app.link).pathname, `/w/${listed.id}`);
});

test("npx conotes opens the folder it runs in only when that folder is a workspace", async () => {
  const where = await place();
  await mkdir(join(where.home, ".conotes"), { recursive: true });
  assert.equal(await workspaceAt(where.home), null);
  assert.equal(await workspaceAt(where.here), null);
  const first = await open(where);
  await first.created({ name: "Garden", location: where.here });
  assert.equal(
    await workspaceAt(join(where.here, "Garden")),
    join(where.here, "Garden"),
  );
});

test("the local app keeps a workspace's folders on this computer and answers with paths only to its own browser", async () => {
  const where = await place();
  const opened = await open(where);
  const workspaceId = await opened.created({
    name: "My notes",
    location: join(where.home, "CoNotes"),
  });
  const app = join(where.home, "code", "app");
  await mkdir(app, { recursive: true });
  const chatId = "5a6b7c8d-9e0f-4a1b-9c2d-3e4f5a6b7c8d";
  const ask = (body: object) =>
    opened.post("/api/home/places", {
      server: "local",
      workspaceId,
      chatId,
      pages: [],
      change: null,
      ...body,
    });
  const picked = await ask({
    change: { kind: "chat", places: [{ kind: "folder", path: app }] },
  });
  assert.equal(picked.status, 200);
  const answer = placesAnswerSchema.parse(await picked.json());
  if (answer.kind !== "shown") throw new Error(answer.message);
  assert.equal(answer.madeDefault, true);
  assert.deepEqual(answer.view.places, [
    { kind: "folder", path: app, branch: null, missing: false },
  ]);
  assert.equal(answer.view.home, where.home);
  const saved = join(where.home, ".conotes", "places.json");
  assert.equal((await stat(saved)).mode & 0o777, 0o600);
  const unknown = await ask({
    workspaceId: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
  });
  assert.equal(unknown.status, 404);
  const stranger = await ask({ server: "https://team.example" });
  assert.equal(stranger.status, 404);
  const keyless = await fetch(`${opened.app.url}/api/home/places`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      server: "local",
      workspaceId,
      chatId,
      pages: [],
      change: null,
    }),
  });
  assert.notEqual(keyless.status, 200);
});
