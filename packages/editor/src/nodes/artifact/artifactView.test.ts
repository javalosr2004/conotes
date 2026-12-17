import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown, serializeDoc } from "@conotes/core";
import { mountView } from "../../testing/dom";

function button(dom: HTMLElement, label: string): HTMLElement {
  const found = [...dom.querySelectorAll("button")].find(
    (each) => each.textContent === label,
  );
  assert.ok(found, label);
  return found;
}

test("an inline artifact shows its frame, and a link shows a card that can turn inline", () => {
  const view = mountView(
    parseMarkdown(
      "![Rainfall](rainfall.html)\n\n[Schedule](schedule.html)\n\n![Layout](layout.svg)\n",
    ).doc,
  );
  const [frame, card, svg] = [...view.dom.querySelectorAll("figure")];
  assert.ok(frame !== undefined && card !== undefined && svg !== undefined);
  assert.ok(frame.querySelector("iframe[sandbox='allow-scripts']"));
  assert.ok(card.classList.contains("is-card"));
  assert.equal(card.querySelector("iframe, img"), null);
  assert.equal(svg.querySelector("img")?.getAttribute("src"), "layout.svg");
  assert.equal(svg.querySelector("iframe"), null);
  button(card, "Show inline").click();
  assert.equal(
    serializeDoc(view.state.doc),
    "![Rainfall](rainfall.html)\n\n![Schedule](schedule.html)\n\n![Layout](layout.svg)\n",
  );
  const turned = view.dom.querySelectorAll("figure")[1];
  assert.ok(turned?.querySelector("iframe"));
  assert.ok(turned instanceof HTMLElement);
  button(turned, "Show as link").click();
  assert.match(
    serializeDoc(view.state.doc),
    /\n\n\[Schedule\]\(schedule\.html\)\n/,
  );
});
