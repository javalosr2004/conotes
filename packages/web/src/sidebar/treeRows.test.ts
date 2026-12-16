import assert from "node:assert/strict";
import { test } from "node:test";
import type { TreeEntry } from "@conotes/protocol";
import { placementAt, planMove, siblingMove, visibleRows } from "./treeRows";

const id = (n: number): string => `00000000-0000-4000-8000-00000000000${n}`;

function page(path: string, n: number): TreeEntry {
  const name = path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/, "");
  return { path, id: id(n), title: name, kind: "page" };
}

const tree = {
  entries: new Map(
    [
      page("Welcome.md", 1),
      page("Garden.md", 2),
      page("Garden/Plan.md", 3),
      page("Garden/Log.md", 4),
      page("Reading.md", 5),
      {
        path: "Garden/beds.svg",
        id: null,
        title: "beds.svg",
        kind: "artifact" as const,
      },
      {
        path: "Garden/data.csv",
        id: null,
        title: "data.csv",
        kind: "file" as const,
      },
    ].map((entry) => [entry.path, entry]),
  ),
  order: { "": ["Welcome.md", "Garden.md", "Reading.md"], Garden: ["Plan.md"] },
};

test("rows follow the manual order, then the rest alphabetically, and hide files", () => {
  const rows = visibleRows(tree, new Set(["Garden.md"]));
  assert.deepEqual(
    rows.map((row) => [row.entry.path, row.level]),
    [
      ["Welcome.md", 1],
      ["Garden.md", 1],
      ["Garden/Plan.md", 2],
      ["Garden/beds.svg", 2],
      ["Garden/Log.md", 2],
      ["Reading.md", 1],
    ],
  );
  const garden = rows[1];
  const plan = rows[2];
  assert.deepEqual([garden?.hasChildren, garden?.expanded], [true, true]);
  assert.deepEqual([plan?.position, plan?.siblings], [1, 3]);
});

test("collapsed pages hide their children", () => {
  assert.equal(visibleRows(tree, new Set()).length, 3);
});

test("the drop placement depends on where the pointer is on the row", () => {
  assert.equal(placementAt(2, 32, true), "before");
  assert.equal(placementAt(16, 32, true), "inside");
  assert.equal(placementAt(30, 32, true), "after");
  assert.equal(placementAt(16, 32, false), "after");
});

test("a move counts every sibling in the folder's order, hidden files too", () => {
  assert.deepEqual(planMove(tree, "Welcome.md", "Reading.md", "after"), {
    path: "Welcome.md",
    parent: null,
    index: 2,
  });
  assert.deepEqual(planMove(tree, "Reading.md", "Welcome.md", "before"), {
    path: "Reading.md",
    parent: null,
    index: 0,
  });
  assert.deepEqual(planMove(tree, "Welcome.md", "Garden/Log.md", "before"), {
    path: "Welcome.md",
    parent: "Garden.md",
    index: 3,
  });
});

test("dropping inside a page puts it last among its children", () => {
  assert.deepEqual(planMove(tree, "Reading.md", "Garden.md", "inside"), {
    path: "Reading.md",
    parent: "Garden.md",
    index: 4,
  });
});

test("a page cannot move into itself, its children or an artifact", () => {
  assert.equal(planMove(tree, "Garden.md", "Garden/Plan.md", "inside"), null);
  assert.equal(planMove(tree, "Garden.md", "Garden.md", "before"), null);
  assert.equal(planMove(tree, "Welcome.md", "Garden/beds.svg", "inside"), null);
});

test("the keyboard moves a page one place among its siblings", () => {
  assert.deepEqual(siblingMove(tree, "Garden.md", 1), {
    path: "Garden.md",
    parent: null,
    index: 2,
  });
  assert.deepEqual(siblingMove(tree, "Garden.md", -1), {
    path: "Garden.md",
    parent: null,
    index: 0,
  });
  assert.equal(siblingMove(tree, "Welcome.md", -1), null);
});

test("the keyboard steps over files the sidebar hides", () => {
  assert.deepEqual(siblingMove(tree, "Garden/Log.md", -1), {
    path: "Garden/Log.md",
    parent: "Garden.md",
    index: 1,
  });
});
