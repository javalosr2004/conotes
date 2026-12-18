import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown } from "@conotes/core";
import { createEditor } from "../createEditor";
import { createMarkdownView } from "../markdownView/markdownView";
import "../testing/dom";
import { createRenderers } from "./renderers";

test("live blocks redraw on registration, show failed source and return to code", async () => {
  const renderers = createRenderers();
  const place = document.body.appendChild(document.createElement("main"));
  const editor = createEditor(place, {
    doc: parseMarkdown("```extra\nsource\n```").doc.toJSON(),
    title: "",
    clientId: "a",
    version: 0,
    onSteps: () => undefined,
    renderers,
  });
  assert.ok(place.querySelector(".code-block"));
  for (const failure of ["create", "show", "async"]) {
    const remove = renderers.add({
      languages: ["extra"],
      create(doc) {
        if (failure === "create") throw new Error("broken");
        return {
          element: doc.createElement("div"),
          show() {
            if (failure === "show") throw new Error("broken");
            return Promise.reject(new Error("broken"));
          },
          destroy: () => undefined,
        };
      },
    });
    await Promise.resolve();
    assert.equal(place.querySelector(".drawing-note")?.textContent, "broken");
    assert.equal(place.querySelector(".drawn-source")?.textContent, "source");
    remove();
    assert.ok(place.querySelector(".code-block"));
  }
  editor.destroy();
  place.remove();
});

test("registering a renderer redraws only the replies and pages that use it", () => {
  const renderers = createRenderers();
  const reply = createMarkdownView(document, {
    className: "reply",
    openLink: () => undefined,
    workspaceFileUrl: (href) => href,
    renderers,
  });
  reply.show("Plain words\n\n- item\n\n  ```extra\n  one\n  ```", false);
  const place = document.body.appendChild(document.createElement("main"));
  const editor = createEditor(place, {
    doc: parseMarkdown("```other\nsource\n```").doc.toJSON(),
    title: "",
    clientId: "a",
    version: 0,
    onSteps: () => undefined,
    renderers,
  });
  const words = reply.element.firstElementChild;
  const list = reply.element.lastElementChild;
  const code = place.querySelector(".code-block");
  renderers.add({
    languages: ["extra"],
    create: (doc) => ({
      element: doc.createElement("div"),
      show: () => null,
      destroy: () => undefined,
    }),
  });
  assert.equal(reply.element.firstElementChild, words);
  assert.notEqual(reply.element.lastElementChild, list);
  assert.equal(place.querySelector(".code-block"), code);
  reply.destroy();
  editor.destroy();
  place.remove();
});
