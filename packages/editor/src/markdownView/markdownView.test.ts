import assert from "node:assert/strict";
import { test } from "node:test";
import "../testing/dom";
import { createMarkdownView } from "./markdownView";

test("a streaming svg block keeps one drawing, in the page, as it grows", () => {
  const view = createMarkdownView(document, {
    className: "reply",
    openLink: () => undefined,
    workspaceFileUrl: () => null,
  });
  document.body.append(view.element);
  const drawing =
    'Here is the plan:\n\n```svg\n<svg viewBox="0 0 400 100"><rect width="200" height="100" fill="#486"/><rect x="200" width="200" height="100" fill="#864"/></svg>\n```\n\nDone.';
  const canvases = new Set<Element>();
  for (let end = 1; end <= drawing.length; end += 7) {
    view.show(drawing.slice(0, end), true);
    for (const canvas of view.element.querySelectorAll(".svg-canvas")) {
      canvases.add(canvas);
    }
  }
  view.show(drawing, false);
  assert.equal(view.element.querySelectorAll(".svg-canvas").length, 1);
  assert.equal(canvases.size, 1);
  assert.equal(view.element.querySelector("iframe"), null);
  assert.equal(view.element.querySelector("pre"), null);
  assert.match(view.element.textContent, /Done\./);
  view.destroy();
});

test("a streaming chart waits quietly for its first point, then draws each as it arrives", () => {
  const view = createMarkdownView(document, {
    className: "reply",
    openLink: () => undefined,
    workspaceFileUrl: () => null,
  });
  document.body.append(view.element);
  const chart =
    '```chart\n{"type":"bar","title":"Harvest","unit":"kg","data":[{"label":"May","value":3},{"label":"June","value":5}]}\n```';
  view.show(chart.slice(0, 30), true);
  assert.equal(view.element.querySelector(".chart"), null);
  assert.equal(view.element.querySelector(".drawing-note:not([hidden])"), null);
  view.show(chart.slice(0, chart.indexOf("},") + 1), true);
  const figure = view.element.querySelector(".chart");
  assert.equal(view.element.querySelectorAll(".chart-data tbody tr").length, 1);
  view.show(chart, false);
  assert.equal(view.element.querySelector(".chart"), figure);
  view.show("```chart\n{}\n```", false);
  assert.match(
    view.element.querySelector(".drawing-note:not([hidden])")?.textContent ??
      "",
    /needs/,
  );
  assert.equal(view.element.querySelectorAll(".chart-data tbody tr").length, 2);
  view.destroy();
});
