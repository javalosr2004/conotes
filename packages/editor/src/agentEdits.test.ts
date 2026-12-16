import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown } from "@conotes/core";
import type { StepJson } from "@conotes/protocol";
import { EditorState, TextSelection } from "prosemirror-state";
import { createEditor } from "./createEditor";
import { revealTickMs } from "./plugins/reveal";
import { selectionAnchor } from "./plugins/selectionAnchor";
import "./testing/dom";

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

const wait = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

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
  assert.equal(
    preview.querySelector(".agent-preview-body > p"),
    firstBlock,
    "the finished block keeps its node",
  );
  assert.equal(preview.querySelectorAll(".agent-preview-body > p").length, 2);
  editor.receiveSteps([insertText(end, " Then the chat.")], "agent:t1", {
    turnId: "00000000-0000-4000-8000-000000000001",
    editId: "e1",
  });
  assert.equal(prose.querySelector(".agent-preview"), null);
  assert.equal(prose.querySelector(".reveal-pending"), null);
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
  const deadline = Date.now() + 10_000;
  while (prose.querySelector(".reveal-pending") !== null) {
    assert.ok(Date.now() < deadline, "the text is revealed in time");
    await wait(revealTickMs);
  }
  assert.ok(prose.querySelector(".reveal-caret") === null);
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
