import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown } from "@conotes/core";
import type { StepJson } from "@conotes/protocol";
import type { StepBatch } from "./collab/collabClient";
import type { EditorSnapshot } from "./commands/editorCommands";
import { createEditor } from "./createEditor";
import "./testing/dom";

function mount(markdown: string): {
  place: HTMLElement;
  sent: StepBatch[];
  snapshots: EditorSnapshot[];
  titles: string[];
  editor: ReturnType<typeof createEditor>;
} {
  const place = document.createElement("main");
  document.body.append(place);
  const sent: StepBatch[] = [];
  const snapshots: EditorSnapshot[] = [];
  const titles: string[] = [];
  const editor = createEditor(place, {
    doc: parseMarkdown(markdown).doc.toJSON(),
    version: 4,
    clientId: "tab-1",
    title: "Roadmap",
    onSteps: (batch) => sent.push(batch),
    onChange: (snapshot) => snapshots.push(snapshot),
    onTitleChange: (title) => titles.push(title),
  });
  return { place, sent, snapshots, titles, editor };
}

test("the editor mounts a title and the page and reports its state", () => {
  const { place, snapshots, editor } = mount("# Goals\n\nShip it.\n");
  assert.equal(place.querySelector(".conotes-title")?.textContent, "Roadmap");
  assert.equal(place.querySelector(".conotes-prose h1")?.textContent, "Goals");
  assert.deepEqual(snapshots.at(-1)?.headings, [
    { id: "b1", level: 1, text: "Goals" },
  ]);
  editor.destroy();
  assert.equal(place.childElementCount, 0);
});

test("local edits go out as step batches at the current version", () => {
  const { sent, editor } = mount("Hello\n");
  assert.equal(editor.run("heading1"), true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.version, 4);
  assert.ok(sent[0].steps.length > 0);
  editor.destroy();
});

test("steps from others apply and confirm our own", () => {
  const { place, sent, snapshots, editor } = mount("Hello\n");
  editor.run("heading1");
  const ours = sent[0]?.steps ?? [];
  editor.receiveSteps(ours, "tab-1");
  const insert: StepJson = {
    stepType: "replace",
    from: 1,
    to: 1,
    slice: { content: [{ type: "text", text: "Oh " }] },
  };
  editor.receiveSteps([insert], "tab-2");
  assert.equal(
    place.querySelector(".conotes-prose h1")?.textContent,
    "Oh Hello",
  );
  assert.equal(sent.length, 1);
  assert.equal(snapshots.at(-1)?.block, "heading1");
  editor.destroy();
});

test("a peer's caret, placed at the server's version, moves past our unconfirmed edits", () => {
  const { place, editor } = mount("Hello\n");
  editor.run("bulletList");
  assert.equal(editor.hasPending(), true);
  editor.setPeers([
    {
      clientId: "tab-2",
      name: "Ana",
      color: "#5b82a6",
      agent: false,
      selection: { anchor: 6, head: 6 },
    },
  ]);
  const caret = place.querySelector(".remote-caret");
  assert.equal(caret?.previousSibling?.textContent, "Hello");
  editor.destroy();
});

test("a snapshot from the server keeps local edits and the editor", () => {
  const { place, sent, editor } = mount("Hello\n");
  const prose = place.querySelector(".conotes-prose");
  editor.run("heading1");
  assert.equal(editor.hasPending(), true);
  const snapshot: unknown = parseMarkdown("Before\n\nHello\n").doc.toJSON();
  editor.rebase(snapshot, 9);
  assert.ok(place.querySelector(".conotes-prose") === prose);
  assert.equal(editor.version(), 9);
  assert.equal(place.querySelector(".conotes-prose p")?.textContent, "Before");
  assert.equal(place.querySelector(".conotes-prose h1")?.textContent, "Hello");
  assert.equal(sent.at(-1)?.version, 9);
  editor.receiveSteps(sent.at(-1)?.steps ?? [], "tab-1");
  assert.equal(editor.hasPending(), false);
  editor.destroy();
});

test("a read-only editor shows the page and cannot be edited", () => {
  const place = document.createElement("div");
  const editor = createEditor(place, {
    doc: parseMarkdown("Hello\n").doc.toJSON(),
    version: 0,
    clientId: "preview",
    title: "Plan",
    onSteps: () => undefined,
    readOnly: true,
  });
  const prose = place.querySelector(".conotes-prose");
  assert.equal(prose?.getAttribute("contenteditable"), "false");
  assert.equal(prose.getAttribute("role"), null);
  assert.equal(prose.getAttribute("tabindex"), "0");
  assert.equal(
    place.querySelector(".conotes-title")?.getAttribute("contenteditable"),
    "false",
  );
  editor.destroy();
});

test("a slash choice without a typed query still runs its command", () => {
  const { place, editor } = mount("Hello\n");
  assert.equal(editor.chooseSlash("toggle"), true);
  assert.ok(place.querySelector(".toggle") !== null);
  editor.destroy();
});

test("node views render charts, tasks, toggles, callouts and page chips", () => {
  const markdown = [
    "- [x] done",
    "",
    "<details>",
    "<summary>More</summary>",
    "",
    "Hidden",
    "",
    "</details>",
    "",
    "> [!TIP]",
    "> Try this",
    "",
    "[Plan](Plan.md)",
    "",
    "```chart",
    '{"type":"bar","title":"Sales","unit":"%","data":[{"label":"Q1","value":4},{"label":"Q2","value":-2}]}',
    "```",
    "",
  ].join("\n");
  const { place, editor } = mount(markdown);
  const box = place.querySelector<HTMLInputElement>(".task-item input");
  assert.equal(box?.checked, true);
  assert.equal(place.querySelector(".toggle-summary")?.textContent, "More");
  assert.equal(
    place.querySelector(".toggle-arrow")?.getAttribute("aria-expanded"),
    "false",
  );
  assert.equal(
    place.querySelector(".callout")?.getAttribute("data-callout"),
    "tip",
  );
  assert.equal(place.querySelector(".page-chip")?.textContent, "Plan");
  assert.equal(place.querySelector(".chart figcaption")?.textContent, "Sales");
  assert.equal(place.querySelectorAll(".chart-bar").length, 2);
  assert.equal(place.querySelectorAll(".chart-data tbody tr").length, 2);
  editor.destroy();
});

test("Markdown insertions undo independently", () => {
  const { editor } = mount("world");
  editor.insertMarkdown("**Hello**");
  const first = editor.markdown();
  assert.match(first, /Hello/);
  editor.insertMarkdown("again");
  assert.equal(editor.run("undo"), true);
  assert.equal(editor.markdown(), first);
  assert.equal(editor.run("undo"), true);
  assert.equal(editor.markdown().trim(), "world");
  editor.destroy();
});
