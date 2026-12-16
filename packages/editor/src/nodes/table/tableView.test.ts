import assert from "node:assert/strict";
import { test } from "node:test";
import { schema } from "@conotes/core";
import { docOf, mountView, n } from "../../testing/dom";

function wideTable(): HTMLElement {
  const row = n.table_row.create(null, [
    n.table_cell.create(null, schema.text("Quarter")),
    n.table_cell.create(null, schema.text("Notes")),
  ]);
  const view = mountView(docOf(n.table.create(null, [row])));
  const scroller = view.dom.querySelector<HTMLElement>(".table-scroll");
  assert.ok(scroller);
  return scroller;
}

function layOut(
  scroller: HTMLElement,
  width: number,
  visible: number,
  left: number,
): void {
  Object.defineProperty(scroller, "scrollWidth", { value: width });
  Object.defineProperty(scroller, "clientWidth", { value: visible });
  Object.defineProperty(scroller, "scrollLeft", {
    value: left,
    configurable: true,
  });
  const page = scroller.ownerDocument.defaultView;
  assert.ok(page);
  scroller.dispatchEvent(new page.Event("scroll"));
}

test("a wide table shows which sides have more columns as it scrolls", () => {
  const scroller = wideTable();
  layOut(scroller, 412, 325, 0);
  assert.equal(scroller.classList.contains("more-before"), false);
  assert.equal(scroller.classList.contains("more-after"), true);
  layOut(scroller, 412, 325, 40);
  assert.equal(scroller.classList.contains("more-before"), true);
  assert.equal(scroller.classList.contains("more-after"), true);
  layOut(scroller, 412, 325, 87);
  assert.equal(scroller.classList.contains("more-before"), true);
  assert.equal(scroller.classList.contains("more-after"), false);
});

test("a table that fits shows no edge fade", () => {
  const scroller = wideTable();
  layOut(scroller, 325, 325, 0);
  assert.equal(scroller.classList.contains("more-before"), false);
  assert.equal(scroller.classList.contains("more-after"), false);
});
