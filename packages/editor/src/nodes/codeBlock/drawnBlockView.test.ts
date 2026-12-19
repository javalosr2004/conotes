import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown } from "@conotes/core";
import { createEditor } from "../../createEditor";
import { createMarkdownView } from "../../markdownView/markdownView";
import type { Replace } from "../../renderers/replaceText";
import { createRenderers } from "../../renderers/renderers";
import "../../testing/dom";

const list = "```list\n[ ] Milk\n[ ] Eggs\n```\n";

function drawn(markdown = list, readOnly = false) {
  const shown: { source: string; replace: Replace | null }[] = [];
  const opened: string[] = [];
  const renderers = createRenderers();
  renderers.add({
    languages: ["list"],
    create(doc) {
      const element = doc.createElement("div");
      element.innerHTML =
        '<button class="tick"><b>Tick</b></button><input class="note"><a class="out" href="Roadmap.md">Plan</a><p class="plain">Text</p>';
      return {
        element,
        show(source, _animate, replace) {
          shown.push({ source, replace });
          return null;
        },
        destroy: () => undefined,
      };
    },
  });
  const place = document.body.appendChild(document.createElement("main"));
  const editor = createEditor(place, {
    doc: parseMarkdown(markdown).doc.toJSON(),
    title: "",
    clientId: "me",
    version: 0,
    onSteps: () => undefined,
    onOpenLink: (href) => opened.push(href),
    renderers,
    readOnly,
  });
  const last = () => {
    const entry = shown.at(-1);
    assert.ok(entry);
    return entry;
  };
  const press = (
    selector: string,
    type: string,
    init: { key?: string; ctrlKey?: boolean; metaKey?: boolean } = {},
  ): boolean => {
    const Kind = type === "keydown" ? KeyboardEvent : MouseEvent;
    const event = new Kind(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      ...init,
    });
    const target = place.querySelector(selector);
    assert.ok(target);
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const undo = (from = ".conotes-prose"): void => {
    press(from, "keydown", { key: "z", ctrlKey: true });
    press(from, "keydown", { key: "z", metaKey: true });
  };
  const editing = () => place.querySelector(".is-editing") !== null;
  return {
    editor,
    place,
    shown,
    last,
    press,
    undo,
    editing,
    opened,
    renderers,
  };
}

test("a drawing replaces its own text as one undo step and keeps its element", () => {
  const { editor, place, last, undo } = drawn(`${list}\nAfter\n`);
  const element = place.querySelector(".tick");
  const { replace } = last();
  assert.equal(replace?.("[x] Milk\r\n[ ] Eggs"), true);
  assert.equal(
    editor.markdown(),
    "```list\n[x] Milk\n[ ] Eggs\n```\n\nAfter\n",
  );
  assert.equal(last().source, "[x] Milk\n[ ] Eggs");
  assert.equal(place.querySelector(".tick"), element);
  assert.equal(last().replace?.("[x] Milk\n[x] Eggs"), true);
  undo();
  assert.match(editor.markdown(), /\[x\] Milk\n\[ \] Eggs/);
  undo();
  assert.match(editor.markdown(), /\[ \] Milk\n\[ \] Eggs/);
  editor.destroy();
});

test("a replacement is refused once the block changed, went away or the editor closed", () => {
  const { editor, last } = drawn();
  const old = last().replace;
  editor.receiveSteps(
    [
      {
        stepType: "replace",
        from: 2,
        to: 3,
        slice: { content: [{ type: "text", text: "x" }] },
      },
    ],
    "ben",
  );
  assert.equal(last().source, "[x] Milk\n[ ] Eggs");
  assert.equal(old?.("gone"), false);
  assert.match(editor.markdown(), /\[x\] Milk/);
  const current = last().replace;
  const size = "[x] Milk\n[ ] Eggs".length + 2;
  editor.receiveSteps(
    [
      {
        stepType: "replace",
        from: 0,
        to: size,
        slice: { content: [{ type: "paragraph" }] },
      },
    ],
    "ben",
  );
  assert.equal(current?.("gone"), false);
  assert.doesNotMatch(editor.markdown(), /gone/);
  editor.destroy();

  const closed = drawn();
  const { replace } = closed.last();
  closed.editor.destroy();
  assert.equal(replace?.("gone"), false);
});

test("a change to one line keeps someone else's change to another", () => {
  const { editor, last } = drawn();
  last().replace?.("[ ] Milk\n[x] Eggs");
  editor.receiveSteps(
    [
      {
        stepType: "replace",
        from: 2,
        to: 3,
        slice: { content: [{ type: "text", text: "x" }] },
      },
    ],
    "ben",
  );
  assert.equal(editor.markdown(), "```list\n[x] Milk\n[x] Eggs\n```\n");
  editor.destroy();
});

test("a drawing can empty its block, and cannot replace while it is being drawn", () => {
  const { editor, last, renderers, place } = drawn();
  assert.equal(last().replace?.(""), true);
  assert.equal(last().source, "");
  assert.equal(last().replace?.("[ ] Tea 🍵"), true);
  assert.equal(last().replace?.("[ ] Tea 🍶"), true);
  assert.match(editor.markdown(), /\[ \] Tea 🍶/);
  editor.destroy();

  const answers: unknown[] = [];
  renderers.add({
    languages: ["eager"],
    create: (doc) => ({
      element: doc.createElement("div"),
      show(source, _animate, replace) {
        answers.push(replace?.(`${source}!`));
        return null;
      },
      destroy: () => undefined,
    }),
  });
  const eager = createEditor(place, {
    doc: parseMarkdown("```eager\nhi\n```").doc.toJSON(),
    title: "",
    clientId: "me",
    version: 0,
    onSteps: () => undefined,
    renderers,
  });
  assert.deepEqual(answers, [false]);
  eager.destroy();
});

test("read-only pages and chat replies draw without a way to replace", () => {
  const { last, editor, renderers, shown } = drawn(list, true);
  assert.equal(last().replace, null);
  editor.destroy();
  const reply = createMarkdownView(document, {
    className: "reply",
    openLink: () => undefined,
    workspaceFileUrl: (href) => href,
    renderers,
  });
  const before = shown.length;
  reply.show(list, false);
  assert.ok(shown.length > before);
  assert.equal(last().replace, null);
  reply.destroy();
});

test("controls keep their own presses and keys, and a double click on the rest opens the source", () => {
  const { editor, press, editing, opened } = drawn(`Before\n\n${list}`);
  assert.equal(press(".tick b", "mousedown"), false);
  assert.equal(press(".note", "mousedown"), false);
  assert.equal(press(".tick", "keydown", { key: "Enter" }), false);
  assert.equal(press(".note", "keydown", { key: "z", ctrlKey: true }), false);
  assert.equal(editing(), false);
  assert.equal(press(".out", "click"), true);
  assert.deepEqual(opened, ["Roadmap.md"]);
  assert.equal(press(".tick b", "dblclick"), false);
  assert.equal(press(".plain", "mousedown"), true);
  assert.equal(editing(), false);
  assert.equal(press(".plain", "dblclick"), true);
  assert.equal(editing(), true);
  press(".plain", "mousedown");
  assert.equal(editing(), false);
  editor.destroy();
});

test("undo works while a button inside the drawing has focus", () => {
  const { editor, undo, last } = drawn();
  last().replace?.("[x] Milk\n[ ] Eggs");
  undo(".tick");
  assert.match(editor.markdown(), /\[ \] Milk/);
  editor.destroy();
});
