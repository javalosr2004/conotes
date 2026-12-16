import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyWorkspace, reduceWorkspace } from "./workspaceState";

const workspaceId = "00000000-0000-4000-8000-000000000001";
const welcome = {
  path: "Welcome.md",
  id: "00000000-0000-4000-8000-000000000002",
  title: "Welcome",
  kind: "page" as const,
};

test("joining replaces the tree, and tree changes upsert and remove entries", () => {
  let state = reduceWorkspace(emptyWorkspace, {
    v: 1,
    type: "workspace.joined",
    workspaceId,
    name: "Notes",
    seq: 1,
    tree: [welcome, { path: "Old.md", id: null, title: "Old", kind: "page" }],
  });
  assert.equal(state.joined, true);
  state = reduceWorkspace(state, {
    v: 1,
    type: "tree.changed",
    seq: 2,
    changes: [
      { kind: "removed", path: "Old.md" },
      { kind: "upserted", entry: { ...welcome, title: "Hello" } },
    ],
  });
  assert.deepEqual([...state.entries.keys()], ["Welcome.md"]);
  assert.equal(state.entries.get("Welcome.md")?.title, "Hello");
});

test("order changes merge per folder, and favorites and trash replace", () => {
  let state = reduceWorkspace(emptyWorkspace, {
    v: 1,
    type: "order.changed",
    order: { "": ["A.md"], B: ["c.md"] },
  });
  state = reduceWorkspace(state, {
    v: 1,
    type: "order.changed",
    order: { B: ["d.md", "c.md"] },
  });
  assert.deepEqual(state.order, { "": ["A.md"], B: ["d.md", "c.md"] });
  state = reduceWorkspace(state, {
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
