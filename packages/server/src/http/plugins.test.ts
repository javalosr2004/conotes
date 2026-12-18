import { applyStorage } from "../workspace/storage";
import type { Store } from "../store/store";
import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { pluginListSchema, savedPluginSchema } from "@conotes/protocol";
import { migrations } from "../store/migrations";
import { openStore } from "../store/store";
import { requestBackup } from "../team/backupSocket";
import { movedStateFile } from "../team/movedState";
import { homeOf } from "../testing/homeOf";
import {
  joinedTab,
  member,
  owner,
  signUpOwner,
  startTestTeam,
  teamspace,
} from "../testing/testTeam";
import { makeWorkspace } from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";
import { Plugins } from "../plugins/plugins";
import { pruneRemovedUserPlugins } from "./plugins";
import { startServer } from "./startServer";

function b64(text: string): string {
  return Buffer.from(text, "utf8").toString("base64");
}

function sampleBundle(
  id = "links",
  version = "1.0.0",
  code = "export default () => {};",
) {
  return [
    {
      path: "manifest.json",
      data: b64(
        JSON.stringify({
          id,
          name: id,
          version,
          apiVersion: 1,
          main: "main.js",
          styles: "styles.css",
        }),
      ),
    },
    { path: "main.js", data: b64(code) },
    { path: "styles.css", data: b64("\uFEFFbutton { color: red }") },
  ];
}

function privateData(
  store: Store,
  user: string,
  workspace: string,
  id: string,
): string {
  return store.preferences.plugin(user, workspace, id, (source) =>
    applyStorage(source, { op: "read" }),
  ).json;
}

test("team plugins: isolation, CSRF, storage roles, bad plugin.json, erase across workspaces, membership and account cleanup", async () => {
  const team = await startTestTeam();
  const anaCookie = await signUpOwner(team);
  const ana = team.server.store.accounts.signInDetails(owner.email)?.user;
  assert.ok(ana);
  const ws1 = await teamspace(team, anaCookie, { "Welcome.md": "# Hi\n" });
  const second = await team.call(
    "/api/workspaces",
    { name: "Second" },
    anaCookie,
  );
  const ws2 = String(second.body.workspaceId);
  const ownerTab = await joinedTab(team, anaCookie, ws1, "owner-tab");
  const viewer = await member(team, ownerTab, "viewer", {
    name: "Ben",
    email: "ben@example.com",
  });
  const editor = await member(team, ownerTab, "editor", {
    name: "Cara",
    email: "cara@example.com",
  });

  const installed = await team.call(
    "/api/plugins",
    { action: "install", bundle: sampleBundle("links", "1.0.0") },
    anaCookie,
  );
  assert.equal(installed.status, 200);
  const list = pluginListSchema.parse(Object.values(installed.body));
  assert.equal(list.length, 1);
  const first = list[0];
  assert.ok(first);

  const ownScript = await fetch(`${team.server.url}${first.root}main.js`, {
    headers: { Cookie: anaCookie, Origin: team.server.url },
  });
  assert.equal(ownScript.status, 200);
  assert.match(await ownScript.text(), /export default/);

  const styles = `${team.server.url}${first.root}styles.css`;
  const cookie = { headers: { Cookie: anaCookie } };
  assert.equal(
    await (await fetch(styles, cookie)).text(),
    "button { color: red }",
  );
  const script = await fetch(
    `${team.server.url}${first.root}main.js?scoped`,
    cookie,
  );
  assert.equal(await script.text(), "export default () => {};");
  assert.equal(
    await (await fetch(`${styles}?scoped`, cookie)).text(),
    '@scope ([data-plugin="links"]) {\nbutton { color: red }\n}',
  );

  const otherMember = await fetch(`${team.server.url}${first.root}main.js`, {
    headers: { Cookie: viewer.cookie, Origin: team.server.url },
  });
  assert.equal(otherMember.status, 404);

  const unauthenticated = await fetch(`${team.server.url}${first.root}main.js`);
  assert.equal(unauthenticated.status, 404);

  const csrf = await fetch(`${team.server.url}/api/plugins`, {
    method: "POST",
    headers: {
      Cookie: anaCookie,
      Origin: "https://evil.example",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      action: "toggle",
      id: "links",
      enabled: false,
    }),
  });
  assert.equal(csrf.status, 404);
  const untouched = await team.call("/api/plugins", undefined, anaCookie);
  assert.equal(
    pluginListSchema.parse(Object.values(untouched.body))[0]?.enabled,
    true,
  );

  await team.call(
    "/api/plugins",
    { action: "install", bundle: sampleBundle("links", "1.0.0") },
    viewer.cookie,
  );
  await team.call(
    "/api/plugins",
    { action: "install", bundle: sampleBundle("links", "1.0.0") },
    editor.cookie,
  );

  const editorWriteShared = await team.call(
    "/api/plugins",
    {
      action: "storage",
      id: "links",
      workspace: ws1,
      scope: "shared",
      operation: { op: "set", key: "fav", json: "true" },
    },
    editor.cookie,
  );
  assert.equal(editorWriteShared.status, 200);

  const viewerReadShared = await team.call(
    "/api/plugins",
    {
      action: "storage",
      id: "links",
      workspace: ws1,
      scope: "shared",
      operation: { op: "read" },
    },
    viewer.cookie,
  );
  assert.equal(viewerReadShared.status, 200);
  assert.deepEqual(JSON.parse(String(viewerReadShared.body.json)), {
    fav: true,
  });

  const viewerWriteShared = await team.call(
    "/api/plugins",
    {
      action: "storage",
      id: "links",
      workspace: ws1,
      scope: "shared",
      operation: { op: "set", key: "fav", json: "false" },
    },
    viewer.cookie,
  );
  assert.equal(viewerWriteShared.status, 403);

  const viewerWriteMine = await team.call(
    "/api/plugins",
    {
      action: "storage",
      id: "links",
      workspace: ws1,
      scope: "mine",
      operation: { op: "set", key: "size", json: '"large"' },
    },
    viewer.cookie,
  );
  assert.equal(viewerWriteMine.status, 200);

  const fileAddress = await fetch(
    `${team.server.url}/files/${ws1}/.conotes/plugins/links/data.json`,
    { headers: { Cookie: anaCookie } },
  );
  assert.equal(fileAddress.status, 404);

  const corruptDir = join(team.data, "plugins", ana.id, "broken");
  await mkdir(corruptDir, { recursive: true });
  await writeFile(join(corruptDir, "plugin.json"), "{not-json");
  const listedWithCorrupt = await team.call(
    "/api/plugins",
    undefined,
    anaCookie,
  );
  assert.equal(listedWithCorrupt.status, 200);
  assert.equal(
    pluginListSchema.parse(Object.values(listedWithCorrupt.body)).length,
    1,
  );

  for (const workspace of [ws1, ws2]) {
    const saved = await team.call(
      "/api/plugins",
      {
        action: "storage",
        id: "links",
        workspace,
        scope: "mine",
        operation: { op: "set", key: "k", json: '"v"' },
      },
      anaCookie,
    );
    assert.equal(saved.status, 200);
  }
  const [updated] = await Promise.all([
    team.call(
      "/api/plugins",
      { action: "install", bundle: sampleBundle("links", "2.0.0") },
      anaCookie,
    ),
    team.call(
      "/api/plugins",
      { action: "toggle", id: "links", enabled: true },
      anaCookie,
    ),
    team.call(
      "/api/plugins",
      { action: "toggle", id: "links", enabled: true },
      anaCookie,
    ),
  ]);
  assert.equal(updated.status, 200);
  const settled = await team.call("/api/plugins", undefined, anaCookie);
  assert.equal(
    pluginListSchema.parse(Object.values(settled.body))[0]?.manifest.version,
    "2.0.0",
  );

  const removed = await team.call(
    "/api/plugins",
    { action: "remove", id: "links", erase: true },
    anaCookie,
  );
  assert.equal(removed.status, 200);
  assert.equal(privateData(team.server.store, ana.id, ws1, "links"), "{}");
  assert.equal(privateData(team.server.store, ana.id, ws2, "links"), "{}");

  team.server.store.workspaces.removeMember(ws1, viewer.userId);
  assert.equal(
    privateData(team.server.store, viewer.userId, ws1, "links"),
    "{}",
  );

  const viewerPluginFolder = join(team.data, "plugins", viewer.userId);
  assert.ok((await readdir(viewerPluginFolder)).includes("links"));
  const rawDb = new DatabaseSync(join(team.data, "conotes.db"));
  rawDb.exec("PRAGMA foreign_keys = ON;");
  rawDb.prepare("DELETE FROM users WHERE id = ?").run(viewer.userId);
  rawDb.close();
  await pruneRemovedUserPlugins(team.data, team.server.store);
  await assert.rejects(readdir(viewerPluginFolder));
});

test("local plugins: removing with erase deletes mine data in every workspace", async () => {
  const home = await mkdtemp(join(tmpdir(), "conotes-local-plugins-"));
  const wsA = await makeWorkspace({ "A.md": "# A\n" });
  const wsB = await makeWorkspace({ "B.md": "# B\n" });
  const hostA = await WorkspaceHost.open(wsA);
  const hostB = await WorkspaceHost.open(wsB);
  const webAppFolder = await mkdtemp(join(tmpdir(), "conotes-web-"));
  await writeFile(join(webAppFolder, "index.html"), "<!doctype html>");
  const key = "local-test-key";
  const server = await startServer({
    webAppFolder,
    host: "127.0.0.1",
    port: 0,
    plugins: new Plugins({
      home: join(home, ".conotes"),
      folderPerPerson: false,
      webAppFolder,
    }),
    key,
    home: homeOf([hostA, hostB]),
  });
  try {
    const post = (body: unknown) =>
      fetch(`${server.url}/api/plugins`, {
        method: "POST",
        headers: {
          "X-CoNotes-Key": key,
          Origin: server.url,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
    assert.equal(
      (await post({ action: "install", bundle: sampleBundle("notes") })).status,
      200,
    );
    for (const workspace of [hostA.id, hostB.id]) {
      assert.equal(
        (
          await post({
            action: "storage",
            id: "notes",
            workspace,
            scope: "mine",
            operation: { op: "set", key: "x", json: "1" },
          })
        ).status,
        200,
      );
    }
    assert.equal(
      (await post({ action: "remove", id: "notes", erase: true })).status,
      200,
    );
    await assert.rejects(
      readdir(join(home, ".conotes", "plugin-data", "notes")),
    );
  } finally {
    await server.close();
    await hostA.close();
    await hostB.close();
    await rm(home, { recursive: true, force: true });
    await rm(webAppFolder, { recursive: true, force: true });
  }
});

test("migration adds plugin_data on an existing database", async () => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-migrate-"));
  const dbPath = join(folder, "conotes.db");
  try {
    const db = new DatabaseSync(dbPath);
    db.exec("PRAGMA foreign_keys = ON;");
    const prior = migrations.slice(0, -1);
    for (const step of prior) {
      if (typeof step === "string") db.exec(step);
      else step(db);
    }
    db.exec(`PRAGMA user_version = ${String(prior.length)};`);
    db.close();

    const store = await openStore(dbPath);
    store.accounts.setSetupCode("code");
    const created = store.accounts.completeSetup("code", {
      name: "Ana",
      email: "ana@example.com",
      passwordHash: "hash",
    });
    assert.ok(typeof created === "object");
    const own = store.workspaces.of(created.id)[0];
    assert.ok(own);
    store.preferences.plugin(created.id, own.id, "links", (source) =>
      applyStorage(source, { op: "set", key: "a", json: "1" }),
    );
    assert.equal(privateData(store, created.id, own.id, "links"), '{"a":1}');
    store.close();
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("backup copies plugins and plugin data, and movedStateFile keeps shared plugin data", async () => {
  assert.equal(movedStateFile("plugins/links/data.json"), "keep");
  assert.equal(movedStateFile("plugins/links/other.json"), "drop");
  assert.equal(movedStateFile("plugins/../data.json"), "drop");

  const team = await startTestTeam();
  const cookie = await signUpOwner(team);
  const ana = team.server.store.accounts.signInDetails(owner.email)?.user;
  assert.ok(ana);
  const ws = await teamspace(team, cookie, { "Welcome.md": "# Hi\n" });
  await team.call(
    "/api/plugins",
    { action: "install", bundle: sampleBundle("images") },
    cookie,
  );
  await team.call(
    "/api/plugins",
    {
      action: "storage",
      id: "images",
      workspace: ws,
      scope: "mine",
      operation: { op: "set", key: "size", json: '"large"' },
    },
    cookie,
  );
  await team.call(
    "/api/plugins",
    {
      action: "storage",
      id: "images",
      workspace: ws,
      scope: "shared",
      operation: { op: "set", key: "pic.png", json: "true" },
    },
    cookie,
  );

  const into = await mkdtemp(join(tmpdir(), "conotes-backup-plugins-"));
  try {
    await requestBackup(team.data, into);
    const copiedPlugin = await readFile(
      join(into, "plugins", ana.id, "images", "plugin.json"),
      "utf8",
    );
    assert.equal(
      savedPluginSchema.parse(JSON.parse(copiedPlugin)).bundle.manifest.id,
      "images",
    );
    const copiedShared = await readFile(
      join(
        into,
        "workspaces",
        ws,
        ".conotes",
        "plugins",
        "images",
        "data.json",
      ),
      "utf8",
    );
    assert.deepEqual(JSON.parse(copiedShared), { "pic.png": true });
    const restored = await openStore(join(into, "conotes.db"));
    assert.deepEqual(JSON.parse(privateData(restored, ana.id, ws, "images")), {
      size: "large",
    });
    restored.close();
  } finally {
    await rm(into, { recursive: true, force: true });
  }
});
