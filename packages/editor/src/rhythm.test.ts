import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { schema } from "@conotes/core";
import type { Node } from "prosemirror-model";
import { docOf, mountView, n, paragraph } from "./testing/dom";

const sheets = [
  "./prose.css",
  "./nodes/callout/callout.css",
  "./nodes/taskItem/taskItem.css",
  "./nodes/toggle/toggle.css",
];

function styled(...blocks: Node[]): HTMLElement {
  const style = document.createElement("style");
  style.textContent = sheets
    .map((sheet) => readFileSync(new URL(sheet, import.meta.url), "utf8"))
    .join("\n");
  document.head.append(style);
  const prose = mountView(docOf(...blocks)).dom;
  prose.classList.add("conotes-prose");
  return prose;
}

function marginTop(element: Element | null): number {
  assert.ok(element);
  return Number.parseFloat(getComputedStyle(element).marginTop || "0");
}

const heading = (text: string) =>
  n.heading.create({ level: 2 }, schema.text(text));
const item = (text: string, checked: boolean | null = null) =>
  n.list_item.create({ checked }, paragraph(text));

test("blocks nested in a callout or quote keep the main column's rhythm", () => {
  const nested = [
    heading("Title"),
    paragraph("Body"),
    paragraph("More"),
    n.bullet_list.create(null, [item("one"), item("two")]),
  ];
  const prose = styled(
    paragraph("Main"),
    paragraph("Next"),
    n.callout.create({ kind: "note" }, nested),
    n.blockquote.create(null, nested),
  );
  const main = marginTop(prose.querySelector("p + p"));
  for (const container of [".callout-body", "blockquote"]) {
    const box = prose.querySelector(container);
    assert.equal(marginTop(box?.querySelector("h2") ?? null), 0);
    assert.equal(marginTop(box?.querySelector("p + p") ?? null), main);
  }
});

test("items of a tight list sit close and a task's text lines up with its box", () => {
  const prose = styled(
    n.bullet_list.create(null, [
      n.list_item.create(null, [heading("Heading item")]),
      item("task", false),
    ]),
  );
  assert.equal(marginTop(prose.querySelector("li > h2")), 0);
  assert.equal(marginTop(prose.querySelector(".task-item > div")), 0);
});
