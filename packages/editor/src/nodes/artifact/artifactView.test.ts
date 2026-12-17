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

test("an HTML artifact shows in its frame, links are cards, and an SVG is a plain picture", () => {
  const view = mountView(
    parseMarkdown(
      "![Rainfall](rainfall.html)\n\n[Schedule](schedule.html)\n\n[Layout](layout.svg)\n\n![Beds](beds.svg)\n",
    ).doc,
  );
  const [frame, card, svgCard, extra] = [
    ...view.dom.querySelectorAll("figure"),
  ];
  assert.ok(frame !== undefined && card !== undefined && svgCard !== undefined);
  assert.equal(extra, undefined);
  assert.equal(
    frame.querySelector("iframe[sandbox='allow-scripts']")?.getAttribute("src"),
    "rainfall.html?embed",
  );
  assert.ok(card.classList.contains("is-card"));
  assert.ok(svgCard.classList.contains("is-card"));
  assert.equal(card.querySelector("iframe, img"), null);
  assert.equal(
    view.dom.querySelector(".image img")?.getAttribute("src"),
    "beds.svg",
  );

  button(card, "Show inline").click();
  const svgCardNow = view.dom.querySelectorAll("figure")[2];
  assert.ok(svgCardNow instanceof HTMLElement);
  button(svgCardNow, "Show inline").click();
  assert.equal(
    serializeDoc(view.state.doc),
    "![Rainfall](rainfall.html)\n\n![Schedule](schedule.html)\n\n![Layout](layout.svg)\n\n![Beds](beds.svg)\n",
  );
  const turned = view.dom.querySelectorAll("figure")[1];
  assert.ok(turned instanceof HTMLElement);
  assert.ok(turned.querySelector("iframe"));
  button(turned, "Show as link").click();
  assert.match(
    serializeDoc(view.state.doc),
    /\n\n\[Schedule\]\(schedule\.html\)\n/,
  );
});
