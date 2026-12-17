import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown } from "@conotes/core";
import type { StepJson } from "@conotes/protocol";
import { EditorState, NodeSelection, TextSelection } from "prosemirror-state";
import { createEditor } from "./createEditor";
import { selectionAnchor } from "./plugins/selectionAnchor";
import { browser } from "./testing/dom";

function mount(markdown: string) {
  const place = document.createElement("main");
  document.body.append(place);
  const editor = createEditor(place, {
    doc: parseMarkdown(markdown).doc.toJSON(),
    version: 0,
    clientId: "tab-1",
    title: "Roadmap",
    onSteps: () => undefined,
  });
  const prose = place.querySelector(".conotes-prose");
  assert.ok(prose instanceof HTMLElement);
  return { place, prose, editor };
}

function insertText(at: number, text: string): StepJson {
  return {
    stepType: "replace",
    from: at,
    to: at,
    slice: { content: [{ type: "text", text }] },
  };
}

test("a long edit streams as a read-only preview and goes when its steps land", () => {
  const { prose, editor } = mount("## Q1\n\nShip the editor.\n");
  const end = 21;
  editor.startPreview({
    editId: "e1",
    from: end,
    to: end,
    label: "Claude Code is writing",
    color: "#5b82a6",
  });
  editor.previewText("e1", "Then the **chat");
  const preview = prose.querySelector(".agent-preview");
  assert.ok(preview);
  assert.equal(preview.getAttribute("contenteditable"), "false");
  assert.equal(preview.querySelector("strong")?.textContent, "chat");
  editor.previewText("e1", "** and more.\n\nSec");
  const firstBlock = preview.querySelector(".agent-preview-body > p");
  editor.previewText("e1", "ond");
  assert.ok(
    preview.querySelector(".agent-preview-body > p") === firstBlock,
    "the finished block keeps its node",
  );
  assert.equal(preview.querySelectorAll(".agent-preview-body > p").length, 2);
  editor.receiveSteps([insertText(end, " Then the chat.")], "agent:t1", {
    turnId: "00000000-0000-4000-8000-000000000001",
    editId: "e1",
  });
  assert.equal(prose.querySelectorAll(".agent-preview").length, 0);
  assert.equal(prose.querySelectorAll(".reveal-pending").length, 0);
  assert.match(prose.textContent, /Ship the editor\. Then the chat\./);
  editor.destroy();
});

test("text an agent writes is revealed word by word with a caret leading", async () => {
  const { prose, editor } = mount("Start.\n");
  editor.receiveSteps([insertText(7, " one two three four five")], "agent:t1", {
    turnId: "00000000-0000-4000-8000-000000000001",
  });
  assert.ok(prose.querySelector(".reveal-pending"));
  assert.ok(prose.querySelector(".reveal-caret"));
  await browser.happyDOM.waitUntilComplete();
  assert.equal(prose.querySelectorAll(".reveal-pending").length, 0);
  assert.equal(prose.querySelectorAll(".reveal-caret").length, 0);
  editor.destroy();
});

test("comment highlights follow their text and mark the active thread", () => {
  const { prose, editor } = mount("Alpha beta gamma.\n");
  editor.setThreads([{ id: "t1", from: 7, to: 11 }]);
  const mark = prose.querySelector(".comment-highlight");
  assert.equal(mark?.textContent, "beta");
  editor.receiveSteps([insertText(1, "Say ")], "tab-2");
  assert.equal(prose.querySelector(".comment-highlight")?.textContent, "beta");
  editor.setActiveThread("t1");
  assert.ok(prose.querySelector(".comment-highlight.is-active"));
  editor.destroy();
});

test("a comment on a whole block marks the block itself", () => {
  const { prose, editor } = mount(
    "Before.\n\n[Rainfall](rainfall.html)\n\nAfter.\n",
  );
  editor.setThreads([{ id: "t1", from: 9, to: 10 }]);
  const marked = prose.querySelector('[data-thread-id="t1"]');
  assert.ok(marked?.classList.contains("artifact"));
  assert.ok(marked?.classList.contains("comment-highlight"));
  editor.destroy();
});

test("starting a comment keeps the chosen text marked until it ends", () => {
  const { prose, editor } = mount("Alpha beta gamma.\n");
  assert.equal(editor.startComment(), null);
  editor.focus();
  editor.selectBlocksIn({ left: -1e6, top: -1e6, right: 1e6, bottom: 1e6 });
  const anchor = editor.startComment();
  assert.equal(anchor?.quote, "Alpha beta gamma.");
  assert.equal(
    prose.querySelector(".comment-highlight.is-draft")?.textContent,
    "Alpha beta gamma.",
  );
  editor.receiveSteps([insertText(1, "Say ")], "tab-2");
  assert.equal(
    prose.querySelector(".comment-highlight.is-draft")?.textContent,
    "Alpha beta gamma.",
  );
  editor.endComment();
  assert.equal(prose.querySelector(".is-draft"), null);
  editor.destroy();
});

test("a chosen image or block is a comment anchor too", () => {
  const doc = parseMarkdown("Look ![North](north.png) here.\n").doc;
  const state = EditorState.create({ doc });
  const chosen = state.apply(
    state.tr.setSelection(NodeSelection.create(doc, 6)),
  );
  assert.equal(selectionAnchor(chosen)?.quote, "\uFFFC");
  assert.equal(selectionAnchor(chosen)?.before, "Look ");
});

test("a selection becomes a comment anchor with text around it", () => {
  const doc = parseMarkdown("The quick brown fox jumps over the dog.\n").doc;
  const state = EditorState.create({ doc });
  assert.equal(selectionAnchor(state), null);
  const selected = state.apply(
    state.tr.setSelection(TextSelection.create(doc, 11, 16)),
  );
  assert.deepEqual(selectionAnchor(selected), {
    quote: "brown",
    before: "The quick ",
    after: " fox jumps over the dog.",
  });
});

test("a preview that rewrites paragraphs stands in their place", () => {
  const { prose, editor } = mount(
    "## Q1\n\nShip the editor.\n\nThen the chat.\n",
  );
  const paragraphs = [...prose.querySelectorAll(":scope > p")];
  editor.startPreview({
    editId: "e2",
    from: 5,
    to: 37,
    label: "Fake agent is writing",
    color: "#5b82a6",
  });
  editor.previewText("e2", "Ship everything.");
  const replaced = paragraphs.map((paragraph) =>
    paragraph.classList.contains("preview-replaced"),
  );
  assert.deepEqual(replaced, [true, true]);
  const preview = prose.querySelector(".agent-preview");
  assert.ok(preview);
  assert.equal(preview.getAttribute("aria-label"), "Fake agent is writing");
  assert.equal(preview.textContent, "Ship everything.");
  editor.destroy();
});
