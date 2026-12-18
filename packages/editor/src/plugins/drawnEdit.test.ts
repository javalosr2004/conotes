import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown } from "@conotes/core";
import {
  drawnEditAt,
  drawnMarkdown,
  drawnSource,
  followingEdit,
} from "./drawnEdit";
import type { DrawnEdit } from "./drawnEdit";

const source = '<svg viewBox="0 0 9 9">\n<rect/>\n<circle/>\n</svg>';

function editOf(text: string, language = "svg"): DrawnEdit | null {
  const { doc } = parseMarkdown("```" + language + "\n" + source + "\n```\n");
  const from = 1 + source.indexOf(text);
  return drawnEditAt(doc, from, from + text.length);
}

function drawingOf(text: string): DrawnEdit {
  const edit = editOf(text);
  assert.ok(edit);
  return edit;
}

const fenced = (text: string) => "```svg\n" + text + "\n```";

test("an edit inside a drawing shows the whole drawing, taking in finished lines", () => {
  const edit = drawingOf("<rect/>\n");
  assert.equal(drawnMarkdown(edit, ""), fenced(source));
  assert.equal(drawnMarkdown(edit, "<pa"), fenced(source));
  assert.equal(
    drawnMarkdown(edit, "<path/>\n<li"),
    fenced(source.replace("<rect/>", "<path/>")),
  );
});

test("a drawing replaced whole, without its fence, draws as it is written", () => {
  assert.equal(
    drawnMarkdown(drawingOf(source), "<svg><g><pa"),
    fenced("<svg><g><pa"),
  );
});

test("a second edit of a drawing carries on from the first", () => {
  const first = drawnSource(drawingOf("<rect/>"), "<path/>");
  const second = followingEdit(drawingOf("<circle/>"), first);
  assert.equal(
    drawnSource(second, "<ellipse/>"),
    source.replace("<rect/>", "<path/>").replace("<circle/>", "<ellipse/>"),
  );
});

test("code that is not a drawing keeps its plain preview", () => {
  assert.equal(editOf("<rect/>", "html"), null);
});
