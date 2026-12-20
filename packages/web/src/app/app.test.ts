import { lifetime } from "./lifetime";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ServerMessage, TreeEntry } from "@conotes/protocol";
import { emptyWorkspace, reduceWorkspace } from "../workspace/workspaceState";
import { commands } from "./commands";
import { eventBus, treeEvents } from "./events";
import { linksOf, pagesOf } from "./content";

test("trees compare identities across moves, renames, reconnects and grants", () => {
  const bus = eventBus();
  const compare = treeEvents(bus.emit);
  let state = emptyWorkspace;
  function receive(message: ServerMessage) {
    const before = state;
    state = reduceWorkspace(before, message);
    compare(message, before, state);
  }
  const seen: string[] = [];
  for (const event of [
    "page.created",
    "page.removed",
    "page.renamed",
    "page.moved",
  ] as const)
    bus.on(event, (page) => seen.push(event + " " + page.title));
  const folder: TreeEntry = {
    kind: "page",
    title: "Home",
    path: "Home",
    id: "home",
  };
  const first: TreeEntry = {
    kind: "page",
    title: "First",
    path: "First.md",
    id: "one",
  };
  const renamed = { ...first, title: "Second", path: "Second.md" };
  const moved = { ...renamed, path: "Home/Second.md" };
  const join = (tree: TreeEntry[]) => {
    receive({
      v: 1,
      type: "workspace.joined",
      workspaceId: "space",
      name: "Demo",
      seq: 0,
      tree,
    });
  };
  function change(entry: TreeEntry, from?: string) {
    const changes: Extract<ServerMessage, { type: "tree.changed" }>["changes"] =
      [];
    if (from) changes.push({ kind: "removed", path: from });
    changes.push({ kind: "upserted", entry });
    receive({ v: 1, type: "tree.changed", seq: 1, changes });
  }
  join([folder]);
  receive({ v: 1, type: "myAccess.changed", role: "editor", pages: [] });
  change(first);
  change(renamed, first.path);
  change(moved, renamed.path);
  join([
    folder,
    first,
    { ...first, id: "away", path: "Away.md", title: "Away" },
  ]);
  receive({ v: 1, type: "myAccess.changed", role: "viewer", pages: [] });
  receive({ v: 1, type: "myAccess.changed", role: "editor", pages: [] });
  change({ ...first, id: "new", path: "New.md", title: "New" });
  receive({
    v: 1,
    type: "tree.changed",
    seq: 2,
    changes: [{ kind: "removed", path: first.path }],
  });
  assert.deepEqual(seen, [
    "page.created First",
    "page.renamed Second",
    "page.moved Second",
    "page.renamed First",
    "page.moved First",
    "page.created Away",
    "page.created New",
    "page.removed First",
  ]);
  const page = pagesOf(state)[0];
  assert.ok(page);
  page.title = "changed";
  assert.equal(state.entries.get("Home")?.title, "Home");
});

test("listeners get separate copies and can unsubscribe after another listener throws", () => {
  const bus = eventBus();
  const calls: string[] = [];
  bus.on("selection.changed", (value) => {
    if (value) value.text = "mutated";
    throw new Error("bad listener");
  });
  const off = bus.on("selection.changed", (value) =>
    calls.push(value?.text ?? ""),
  );
  bus.emit("selection.changed", { pageId: "one", text: "selected" });
  off();
  bus.emit("selection.changed", null);
  assert.deepEqual(calls, ["selected"]);
});

test("command registration protects shortcuts and metadata and releases keys", () => {
  const { api } = commands(
    () => ({ page: null, selection: null }),
    (stop) => stop,
  );
  const item = {
    id: "one",
    name: "Test",
    hotkey: "Mod+K",
    run: () => undefined,
  };
  const remove = api.add(item);
  const copy = api.list()[0];
  assert.ok(copy);
  copy.name = "edited";
  assert.equal(api.list()[0]?.name, "Test");
  assert.throws(
    () => api.add({ ...item, id: "two", hotkey: "Ctrl+k" }),
    /already taken/,
  );
  for (const hotkey of ["k", "Mod+W", "Cmd+Shift+T"])
    assert.throws(() => api.add({ ...item, id: "two", hotkey }), /reserved/);
  remove();
  api.add(item);
  remove();
  assert.equal(api.run(item.id), true);
});

test("workspace disposal removes commands and listeners exactly once", () => {
  const { track, dispose } = lifetime();
  const bus = eventBus();
  let calls = 0;
  const { api } = commands(() => ({ page: null, selection: null }), track);
  const remove = api.add({ id: "test", name: "Test", run: () => undefined });
  track(
    bus.on("page.opened", () => {
      calls++;
    }),
  );
  const stop = track(() => {
    calls++;
  });
  dispose();
  stop();
  remove();
  bus.emit("page.opened", "after");
  assert.equal(calls, 1);
  assert.deepEqual(api.list(), []);
});

test("links resolve relative pages, files and missing targets", () => {
  const entries = new Map<string, TreeEntry>([
    [
      "Garden.md",
      { kind: "page", path: "Garden.md", id: "garden", title: "Garden" },
    ],
    [
      "Beds/plan.svg",
      { kind: "file", path: "Beds/plan.svg", id: null, title: "plan" },
    ],
  ]);
  const links = linksOf(
    { ...emptyWorkspace, entries },
    "Beds/Notes.md",
    "See [hello](../Garden.md) ![plan](plan.svg) [missing **bold**](gone.md) [outside](https://example.org)",
  );
  assert.deepEqual(
    links.map((link) => link.target),
    [
      { page: "garden" },
      { file: "Beds/plan.svg" },
      { file: "Beds/gone.md" },
      { external: "https://example.org" },
    ],
  );
  assert.equal(links[2]?.text, "missing bold");
  assert.deepEqual(
    links.map((link) => link.broken),
    [false, false, true, false],
  );
});
