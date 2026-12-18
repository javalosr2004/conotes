import assert from "node:assert/strict";
import { test } from "node:test";
import "../testing/dom";
import { createMarkdownView } from "./markdownView";

test("a streaming svg block keeps one frame and follows the drawing as it grows", () => {
  const view = createMarkdownView(document, {
    className: "reply",
    openLink: () => undefined,
    workspaceFileUrl: () => null,
  });
  document.body.append(view.element);
  const drawing =
    'Here is the plan:\n\n```svg\n<svg viewBox="0 0 400 100"><rect width="200" height="100" fill="#486"/><rect x="200" width="200" height="100" fill="#864"/></svg>\n```\n\nDone.';
  const frames = new Set<Element>();
  for (let end = 1; end <= drawing.length; end += 7) {
    view.show(drawing.slice(0, end), true);
    for (const frame of view.element.querySelectorAll("iframe")) {
      frames.add(frame);
    }
  }
  view.show(drawing, false);
  const shown = view.element.querySelectorAll("iframe");
  assert.equal(shown.length, 1);
  assert.equal(frames.size, 1);
  const frame = shown[0];
  assert.ok(frame instanceof window.HTMLIFrameElement);
  assert.match(frame.style.aspectRatio, /^4( \/ 1)?$/);
  assert.equal(view.element.querySelector("pre"), null);
  assert.match(view.element.textContent, /Done\./);
  view.destroy();
});
