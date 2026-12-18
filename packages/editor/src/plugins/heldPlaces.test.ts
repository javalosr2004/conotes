import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown } from "@conotes/core";
import { createEditor } from "../createEditor";
import type { EditorHandle } from "../createEditor";
import "../testing/dom";

function open(markdown: string, readOnly = false): EditorHandle {
  const place = document.createElement("main");
  document.body.append(place);
  return createEditor(place, {
    doc: parseMarkdown(markdown).doc.toJSON(),
    version: 0,
    clientId: "tab-1",
    title: "Page",
    readOnly,
    onSteps: () => undefined,
  });
}

test("a held place follows edits and a fresh copy of the page", () => {
  const editor = open("Start end\n");
  const place = editor.holdPlace("Saving…");
  assert.ok(place);
  editor.insertMarkdown("Typed ");
  assert.match(document.body.textContent, /Saving…/);
  editor.rebase(parseMarkdown("Start end\n").doc.toJSON(), 1);
  assert.equal(place.insert("![a](a.png)"), true);
  assert.equal(editor.markdown().match(/!\[a\]\(a\.png\)/g)?.length, 1);
  assert.doesNotMatch(document.body.textContent, /Saving…/);
  assert.equal(place.insert("again"), false);
  editor.destroy();
});

test("a held place stays by its words when a fresh copy has new text above", () => {
  const editor = open("First\n\nSecond\n");
  editor.chooseSlash();
  const place = editor.holdPlace("Saving…");
  editor.rebase(parseMarkdown("New line\n\nFirst\n\nSecond\n").doc.toJSON(), 1);
  assert.equal(place?.insert("![a](a.png)"), true);
  assert.equal(editor.markdown(), "New line\n\n![a](a.png)First\n\nSecond\n");
  editor.destroy();
});

test("a released place inserts nothing and a page for reading has none", () => {
  const editor = open("Text\n");
  const place = editor.holdPlace("Saving…");
  place?.release();
  assert.equal(place?.insert("more"), false);
  assert.equal(editor.markdown(), "Text\n");
  const held = editor.holdPlace("Saving…");
  editor.destroy();
  assert.equal(held?.insert("more"), false);
  assert.equal(open("Text\n", true).holdPlace("Saving…"), null);
});
