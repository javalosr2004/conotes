import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type { Access } from "@conotes/core";
import { storageLimit } from "@conotes/protocol";
import type { ClientMessage } from "@conotes/protocol";
import { TestClient, pageIdAt } from "../testing/testClient";
import { makeWorkspace, readText } from "../testing/workspaceFolder";
import { WorkspaceHost } from "./workspaceHost";

const app = "Plan/board.html";
const data = "Plan/board.data.json";
const files = { "Plan.md": "Plan\n", [app]: "board" };
type Operation = Extract<
  ClientMessage,
  { type: "storage.request" }
>["operation"];
const set = (key: string, json: string): Operation => ({
  op: "set",
  key,
  json,
});

async function ask(
  tab: TestClient,
  operation: Operation = { op: "read" },
  path = app,
) {
  const id = randomUUID();
  await tab.request({ v: 1, type: "storage.request", id, path, operation });
  const reply = tab.messages.find(
    (m) => m.type === "storage.result" && m.id === id,
  );
  assert.ok(reply?.type === "storage.result");
  if ("error" in reply.result) return reply.result.error;
  assert.ok("json" in reply.result);
  return reply.result.json;
}

test("shared storage merges simultaneous keys with disk edits, preserves special names and deletes per key", async (t) => {
  const folder = await makeWorkspace(files);
  const host = await WorkspaceHost.open(folder);
  t.after(() => host.close());
  const a = new TestClient(host, "a");
  const b = new TestClient(host, "b");
  assert.equal(await ask(a), "{}");
  await writeFile(join(folder, data), '{"disk":true}');
  await Promise.all([
    ask(a, set("z", "null")),
    ask(b, set("__proto__", '{"__proto__":42}')),
  ]);
  assert.equal(
    await readText(folder, data),
    '{\n  "__proto__": {\n    "__proto__": 42\n  },\n  "disk": true,\n  "z": null\n}\n',
  );
  await ask(a, { op: "delete", key: "z" });
  assert.equal(await ask(b), '{"__proto__":{"__proto__":42},"disk":true}');
  await ask(a, set("disk", "false"));
  assert.equal(await ask(b), '{"__proto__":{"__proto__":42},"disk":false}');
});

test("storage checks a guest's current role on the containing page on every request", async (t) => {
  const folder = await makeWorkspace({ ...files, "other.html": "private" });
  const guest: Access = { role: null, pages: [] };
  const host = await WorkspaceHost.open(folder, { accessOf: () => guest });
  t.after(() => host.close());
  const pageId = pageIdAt(host, "Plan.md");
  guest.pages = [{ pageId, role: "viewer" }];
  const tab = new TestClient(host, "guest");
  assert.equal(await ask(tab), "{}");
  assert.match(await ask(tab, set("x", "1")), /only read/);
  assert.match(await ask(tab, { op: "read" }, "other.html"), /No such/);
  guest.pages = [{ pageId, role: "editor" }];
  assert.equal(await ask(tab, set("x", "1")), '{"x":1}');
  guest.pages = [];
  assert.match(await ask(tab), /No such/);
  assert.match(await ask(tab, { op: "delete", key: "x" }), /No such/);
  assert.equal(await readText(folder, data), '{\n  "x": 1\n}\n');
});

test("invalid and oversized files stay untouched until repaired and limits include JSON formatting", async (t) => {
  const folder = await makeWorkspace(files);
  const host = await WorkspaceHost.open(folder);
  t.after(() => host.close());
  const tab = new TestClient(host, "tab");
  for (const broken of [
    "{",
    "null",
    "[]",
    "42",
    " ".repeat(storageLimit + 1),
  ]) {
    await writeFile(join(folder, data), broken);
    assert.match(await ask(tab), /JSON object|1 MB/);
    assert.match(await ask(tab, set("k", "2")), /JSON object|1 MB/);
    assert.equal(await readText(folder, data), broken);
  }
  await writeFile(join(folder, data), "{}");
  assert.match(await ask(tab, set("k".repeat(201), "1")), /200/);
  assert.match(
    await ask(tab, set("k", JSON.stringify("é".repeat(storageLimit / 2)))),
    /1 MB/,
  );
  assert.equal(await ask(tab), "{}");
  assert.match(await ask(tab, set("k".repeat(200), "2")), /:2/);
});

test("an app cannot store through symlinks or under workspace state", async (t) => {
  const folder = await makeWorkspace({ ...files, "other.json": "{}" });
  await symlink("../other.json", join(folder, data));
  await symlink("Plan", join(folder, "alias"));
  const host = await WorkspaceHost.open(folder);
  t.after(() => host.close());
  const tab = new TestClient(host, "tab");
  for (const path of [
    app,
    "alias/board.html",
    ".conotes/app.html",
    "missing.html",
  ]) {
    assert.doesNotMatch(await ask(tab, set("x", "1"), path), /^\{/);
  }
  assert.equal(await readText(folder, "other.json"), "{}");
});

test("renaming, moving, trashing and restoring an app reserves both filenames", async (t) => {
  const folder = await makeWorkspace({
    ...files,
    [data]: '{"ok":true}',
    "Next.md": "Next",
    "Next/cards.data.json": "{}",
  });
  const host = await WorkspaceHost.open(folder);
  t.after(() => host.close());
  const tab = new TestClient(host, "tab");
  await tab.request({
    v: 1,
    type: "page.rename",
    path: app,
    title: "cards.html",
  });
  await tab.request({
    v: 1,
    type: "page.move",
    path: "Plan/cards.html",
    parent: "Next.md",
    index: 0,
  });
  const path = "Next/cards 2.html";
  assert.equal(await ask(tab, { op: "read" }, path), '{"ok":true}');
  await tab.request({ v: 1, type: "page.trash", path });
  await tab.request({ v: 1, type: "trash.list" });
  const item = tab.last("trash.listed")?.items[0];
  assert.ok(item);
  await tab.request({ v: 1, type: "trash.restore", trashId: item.id });
  assert.equal(await ask(tab, { op: "read" }, path), '{"ok":true}');
  assert.equal(await readText(folder, "Next/cards.data.json"), "{}");
});

test("apps that differ only in .htm and .html keep separate data", async (t) => {
  const folder = await makeWorkspace({ ...files, "Plan/board.htm": "other" });
  const host = await WorkspaceHost.open(folder);
  t.after(() => host.close());
  const tab = new TestClient(host, "tab");
  await ask(tab, set("x", "1"));
  assert.equal(await ask(tab, { op: "read" }, "Plan/board.htm"), "{}");
});

test("a named data file requires access to both paths and stays behind on trash", async (t) => {
  const guest: Access = { role: null, pages: [] };
  const folder = await makeWorkspace({
    ...files,
    "Other.md": "Other",
    "Other/tasks.data.json": '{"a":1}',
    [app]: '<meta content="../Other/tasks.data.json" name="conotes-data">',
  });
  const host = await WorkspaceHost.open(folder, { accessOf: () => guest });
  t.after(() => host.close());
  guest.pages = [{ pageId: pageIdAt(host, "Plan.md"), role: "editor" }];
  const tab = new TestClient(host, "guest");
  assert.match(await ask(tab), /No such/);
  guest.pages = [
    ...guest.pages,
    { pageId: pageIdAt(host, "Other.md"), role: "viewer" },
  ];
  assert.equal(await ask(tab), '{"a":1}');
  assert.match(await ask(tab, set("a", "2")), /only read/);
  guest.role = "editor";
  guest.pages = [];
  assert.equal(await ask(tab, set("a", "2")), '{"a":2}');
  await writeFile(
    join(folder, app),
    '<meta name="conotes-data" content="board.data.json">',
  );
  await ask(tab, set("kept", "true"));
  await tab.request({ v: 1, type: "page.trash", path: app });
  assert.match(await readText(folder, data), /kept/);
});

test("invalid declarations never fall back to the default file", async (t) => {
  const folder = await makeWorkspace(files);
  const host = await WorkspaceHost.open(folder);
  t.after(() => host.close());
  const tab = new TestClient(host, "tab");
  for (const name of [
    "../../out.data.json",
    "/.data.json",
    ".hidden.data.json",
    "../.conotes/x.data.json",
    "tasks.json",
    "/tasks.data.json",
  ]) {
    await writeFile(
      join(folder, app),
      `<meta name="conotes-data" content="${name}">`,
    );
    assert.match(await ask(tab, set("x", "1")), /visible/);
  }
});

test("two apps can name one new file relative to different folders", async (t) => {
  const folder = await makeWorkspace({
    ...files,
    [app]: '<meta name="conotes-data" content="../Shared/tasks.data.json">',
    "list.html": '<meta content="Shared/tasks.data.json" name="conotes-data">',
  });
  const host = await WorkspaceHost.open(folder);
  t.after(() => host.close());
  const tab = new TestClient(host, "tab");
  assert.equal(await ask(tab, set("x", "1")), '{"x":1}');
  assert.equal(await ask(tab, { op: "read" }, "list.html"), '{"x":1}');
  assert.equal(tab.last("storage.result")?.dataPath, "Shared/tasks.data.json");
});
