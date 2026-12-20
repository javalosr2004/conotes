import assert from "node:assert/strict";
import { test } from "node:test";
import { missingWikiPage } from "./wikiLinks";
import { emptyWorkspace, reduceWorkspace, roleOn } from "./workspaceState";

const workspaceId = "00000000-0000-4000-8000-000000000001";
const welcome = {
  path: "Welcome.md",
  id: "00000000-0000-4000-8000-000000000002",
  title: "Welcome",
  kind: "page" as const,
};
const research = {
  path: "Research",
  id: "00000000-0000-4000-8000-000000000003",
  title: "Research",
  kind: "page" as const,
};
const sources = {
  path: "Research/Sources.md",
  id: "00000000-0000-4000-8000-000000000004",
  title: "Sources",
  kind: "page" as const,
};

test("joining takes the tree and its order, and tree changes update both", () => {
  let state = reduceWorkspace(emptyWorkspace, {
    v: 1,
    type: "workspace.joined",
    workspaceId,
    name: "Notes",
    seq: 1,
    tree: [research, sources, welcome],
  });
  assert.equal(state.joined, true);
  assert.deepEqual(state.order, {
    "": ["Research", "Welcome.md"],
    Research: ["Sources.md"],
  });
  state = reduceWorkspace(state, {
    v: 1,
    type: "tree.changed",
    seq: 2,
    changes: [
      { kind: "removed", path: "Research/Sources.md" },
      { kind: "upserted", entry: { ...welcome, title: "Hello" } },
      { kind: "ordered", folder: "", names: ["Welcome.md", "Research"] },
    ],
  });
  assert.deepEqual([...state.entries.keys()], ["Research", "Welcome.md"]);
  assert.equal(state.entries.get("Welcome.md")?.title, "Hello");
  assert.deepEqual(state.order[""], ["Welcome.md", "Research"]);
});

test("favorites and trash replace what was there", () => {
  let state = reduceWorkspace(emptyWorkspace, {
    v: 1,
    type: "favorites.changed",
    pageIds: [welcome.id],
  });
  state = reduceWorkspace(state, { v: 1, type: "trash.listed", items: [] });
  assert.deepEqual([state.favorites, state.trash], [[welcome.id], []]);
});

test("messages for pages and chats leave the workspace untouched", () => {
  const state = reduceWorkspace(emptyWorkspace, {
    v: 1,
    type: "error",
    code: "forbidden",
    message: "No",
  });
  assert.equal(state, emptyWorkspace);
});

test("a page's role is the nearest rule above it, or the workspace role", () => {
  let state = reduceWorkspace(emptyWorkspace, {
    v: 1,
    type: "workspace.joined",
    workspaceId,
    name: "Notes",
    seq: 1,
    tree: [research, sources, welcome],
  });
  assert.equal(roleOn(state, sources.id), "owner");
  state = reduceWorkspace(state, {
    v: 1,
    type: "myAccess.changed",
    role: "editor",
    pages: [{ pageId: research.id, role: "viewer" }],
  });
  assert.equal(roleOn(state, welcome.id), "editor");
  assert.equal(roleOn(state, sources.id), "viewer");
  state = reduceWorkspace(state, {
    v: 1,
    type: "myAccess.changed",
    role: null,
    pages: [{ pageId: sources.id, role: "commenter" }],
  });
  assert.equal(roleOn(state, sources.id), "commenter");
  assert.equal(roleOn(state, welcome.id), null);
});

test("missing wikilinks create only writable pages in existing locations", () => {
  const state = reduceWorkspace(emptyWorkspace, {
    v: 1,
    type: "workspace.joined",
    workspaceId,
    name: "Notes",
    seq: 1,
    tree: [research, sources, welcome],
  });
  const target = (name: string) => missingWikiPage(state, sources.path, name);
  assert.deepEqual(target("New.md#Details"), { title: "New", parent: null });
  assert.deepEqual(target("../New"), target("New"));
  assert.deepEqual(target("research/New"), {
    title: "New",
    parent: research.path,
  });
  assert.deepEqual(target("./New"), target("Research/New"));
  assert.deepEqual(target("Welcome/New"), {
    title: "New",
    parent: welcome.path,
  });
  for (const name of [
    "Sources",
    "#Section",
    "new.png",
    "unknown/New",
    "../../New",
    "CONOTES",
    "Bad:name",
    "New/",
    "x".repeat(121),
  ]) {
    assert.equal(target(name), null, name);
  }
  const limited = reduceWorkspace(state, {
    v: 1,
    type: "myAccess.changed",
    role: "viewer",
    pages: [{ pageId: research.id, role: "editor" }],
  });
  assert.equal(missingWikiPage(limited, sources.path, "New"), null);
  assert.deepEqual(
    missingWikiPage(limited, sources.path, "./New"),
    target("./New"),
  );
});
