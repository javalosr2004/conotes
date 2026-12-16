import assert from "node:assert/strict";
import { test } from "node:test";
import {
  emptyEditorView,
  slashKeyOutcome,
  withSelection,
  withSlash,
} from "./editorView";

test("the slash menu opens at the first item and moves with the arrow keys", () => {
  const view = withSlash(emptyEditorView, "he");
  assert.deepEqual(view.slash, { query: "he", active: 0 });
  const down = slashKeyOutcome(view, "ArrowDown", 3);
  if (down.kind !== "move") assert.fail("the arrow key moves the slash menu");
  assert.equal(down.view.slash?.active, 1);
  assert.deepEqual(slashKeyOutcome(down.view, "Enter", 3), {
    kind: "choose",
    index: 1,
  });
  assert.deepEqual(slashKeyOutcome(view, "Escape", 3), { kind: "close" });
  assert.deepEqual(slashKeyOutcome(view, "Enter", 0), { kind: "ignore" });
  assert.deepEqual(slashKeyOutcome(emptyEditorView, "Enter", 3), {
    kind: "ignore",
  });
});

test("a new query restarts at the top, and the same selection keeps the view", () => {
  const moved = { ...emptyEditorView, slash: { query: "h", active: 2 } };
  assert.equal(withSlash(moved, "he").slash?.active, 0);
  assert.equal(withSlash(moved, "h"), moved);
  const selection = {
    empty: false,
    focused: true,
    block: "paragraph" as const,
    marks: ["bold" as const],
  };
  const view = withSelection(emptyEditorView, selection);
  assert.equal(withSelection(view, { ...selection, marks: ["bold"] }), view);
});
