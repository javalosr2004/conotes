import assert from "node:assert/strict";
import { test } from "node:test";
import { schema } from "@conotes/core";
import { TextSelection } from "prosemirror-state";
import { BlockSelection } from "../../plugins/blockSelection";
import { writeBelow } from "../../plugins/lineBelow";
import { docOf, mountView, n, paragraph, pressKey } from "../../testing/dom";

function codeView(text: string, from: number, to = from) {
  const code = n.code_block.create(null, schema.text(text));
  const view = mountView(docOf(paragraph("before"), code));
  const start = view.state.doc.child(0).nodeSize + 1;
  view.dispatch(
    view.state.tr.setSelection(
      TextSelection.create(view.state.doc, start + from, start + to),
    ),
  );
  return view;
}

function codeText(view: ReturnType<typeof mountView>): string {
  return view.state.doc.child(1).textContent;
}

test("Tab in a code block indents at the caret instead of leaving", () => {
  const view = codeView("if (a) {\nb();\n}", 9);
  assert.equal(pressKey(view, "Tab"), true);
  assert.equal(codeText(view), "if (a) {\n  b();\n}");
});

test("Tab and Shift-Tab indent and outdent every selected line", () => {
  const view = codeView("one\ntwo\nthree", 1, 6);
  assert.equal(pressKey(view, "Tab"), true);
  assert.equal(codeText(view), "  one\n  two\nthree");
  assert.equal(pressKey(view, "Tab", true), true);
  assert.equal(codeText(view), "one\ntwo\nthree");
});

test("Shift-Tab with nothing to outdent lets focus move back", () => {
  const view = codeView("one", 1);
  assert.equal(pressKey(view, "Tab", true), false);
  assert.equal(codeText(view), "one");
});

test("Escape selects the code block, and a second Escape leaves the editor", () => {
  const view = codeView("one", 1);
  assert.equal(pressKey(view, "Escape"), true);
  const selection = view.state.selection;
  assert.ok(selection instanceof BlockSelection);
  assert.equal(selection.content().content.firstChild?.type, n.code_block);
  let blurred = false;
  view.dom.blur = () => {
    blurred = true;
  };
  assert.equal(pressKey(view, "Escape"), true);
  assert.ok(blurred);
});

test("the language field is out of the Tab order and has a shortcut", () => {
  const view = codeView("one", 1);
  const input = view.dom.querySelector("input.code-language");
  assert.ok(input instanceof HTMLInputElement);
  assert.equal(input.tabIndex, -1);
  assert.match(input.getAttribute("aria-keyshortcuts") ?? "", /Alt\+L/);
  const pressed =
    pressKey(view, "l", false, { altKey: true, metaKey: true }) ||
    pressKey(view, "l", false, { altKey: true, ctrlKey: true });
  assert.equal(pressed, true);
  assert.ok(document.activeElement === input);
});

test("ArrowDown on the last line of a page that ends in code starts a line below", () => {
  const view = codeView("one\ntwo", 1);
  pressKey(view, "ArrowDown");
  assert.equal(view.state.doc.childCount, 2);
  view.dispatch(
    view.state.tr.setSelection(
      TextSelection.create(view.state.doc, view.state.doc.content.size - 1),
    ),
  );
  assert.equal(pressKey(view, "ArrowDown"), true);
  assert.equal(view.state.doc.childCount, 3);
  assert.equal(view.state.selection.$head.parent.type, n.paragraph);
  assert.equal(codeText(view), "one\ntwo");
});

test("a click below the page's last block starts a line only after a block typing cannot leave", () => {
  const view = codeView("one", 1);
  assert.equal(writeBelow(view, -1), false);
  assert.equal(writeBelow(view, 10_000), true);
  assert.equal(view.state.doc.childCount, 3);
  assert.equal(writeBelow(view, 10_000), false);
  assert.equal(view.state.doc.childCount, 3);
});
