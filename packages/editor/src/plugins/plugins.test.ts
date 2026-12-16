import assert from "node:assert/strict";
import { test } from "node:test";
import { splitBlock } from "prosemirror-commands";
import { schema } from "@conotes/core";
import { docOf, mountView, n, paragraph, typeText } from "../testing/dom";
import { markRemote } from "./arrival";
import { blockIds } from "./blockIds";
import { setPeers } from "./presence";

test("block ids stay with their blocks through typing, splits and type changes", () => {
  const view = mountView(docOf(paragraph("one"), paragraph("two")), 3);
  assert.deepEqual(blockIds(view.state), ["b1", "b2"]);
  typeText(view, "x");
  splitBlock(view.state, (tr) => {
    view.dispatch(tr);
  });
  assert.deepEqual(blockIds(view.state), ["b1", "b3", "b2"]);
  view.dispatch(view.state.tr.setBlockType(1, 2, n.heading, { level: 1 }));
  assert.deepEqual(blockIds(view.state), ["b1", "b3", "b2"]);
  view.dispatch(view.state.tr.delete(0, view.state.doc.child(0).nodeSize));
  assert.deepEqual(blockIds(view.state), ["b3", "b2"]);
  const ids = [...view.dom.querySelectorAll("[data-block-id]")].map((block) =>
    block.getAttribute("data-block-id"),
  );
  assert.deepEqual(ids, ["b3", "b2"]);
});

test("one remote block fades in and several arrive as a section", () => {
  const view = mountView(docOf(paragraph("start")));
  const end = view.state.doc.content.size;
  view.dispatch(markRemote(view.state.tr.insert(end, paragraph("new"))));
  assert.equal(
    view.dom.lastElementChild?.classList.contains("arriving-block"),
    true,
  );
  view.dispatch(
    markRemote(
      view.state.tr.insert(view.state.doc.content.size, [
        n.heading.create({ level: 2 }, null),
        paragraph("body"),
      ]),
    ),
  );
  const arriving = view.dom.querySelectorAll(".arriving-section");
  assert.equal(arriving.length, 2);
  assert.equal(
    view.dom.firstElementChild?.className.includes("arriving"),
    false,
  );
});

test("local blocks do not animate", () => {
  const view = mountView(docOf(paragraph("start")));
  view.dispatch(
    view.state.tr.insert(view.state.doc.content.size, paragraph("mine")),
  );
  assert.equal(view.dom.querySelectorAll("[class*=arriving]").length, 0);
});

test("remote carets and selections draw in the peer's colour, never our own", () => {
  const view = mountView(docOf(paragraph("hello world")));
  view.dispatch(
    setPeers(view.state.tr, [
      {
        clientId: "ana",
        name: "Ana",
        color: "#5b82a6",
        agent: false,
        selection: { anchor: 1, head: 6 },
      },
      {
        clientId: "me",
        name: "Me",
        color: "#5d8f72",
        agent: false,
        selection: { anchor: 2, head: 2 },
      },
      {
        clientId: "bot",
        name: "Claude",
        color: "#a8844c",
        agent: true,
        selection: { anchor: 99, head: 99 },
      },
    ]),
  );
  const carets = [...view.dom.querySelectorAll(".remote-caret")];
  assert.deepEqual(
    carets.map((caret) => caret.getAttribute("data-client-id")),
    ["ana", "bot"],
  );
  assert.equal(carets[1]?.classList.contains("is-agent"), true);
  const selection = view.dom.querySelector(".remote-selection");
  assert.equal(selection?.textContent, "hello");
  assert.match(selection.getAttribute("style") ?? "", /#5b82a633/);
});

test("remote carets move with edits made before them", () => {
  const view = mountView(docOf(paragraph("hello")));
  view.dispatch(
    setPeers(view.state.tr, [
      {
        clientId: "ana",
        name: "Ana",
        color: "#5b82a6",
        agent: false,
        selection: { anchor: 6, head: 6 },
      },
    ]),
  );
  view.dispatch(view.state.tr.insertText("oh ", 1));
  const caret = view.dom.querySelector(".remote-caret");
  assert.equal(caret?.previousSibling?.textContent, "oh hello");
});

test("a caret that lands between table cells is drawn inside a cell, not as a new one", () => {
  const cell = (text: string) => n.table_cell.create(null, schema.text(text));
  const view = mountView(
    docOf(
      n.table.create(null, [n.table_row.create(null, [cell("a"), cell("b")])]),
    ),
  );
  view.dispatch(
    setPeers(view.state.tr, [
      {
        clientId: "ana",
        name: "Ana",
        color: "#5b82a6",
        agent: false,
        selection: { anchor: 8, head: 8 },
      },
    ]),
  );
  const row = view.dom.querySelector("tr");
  assert.deepEqual(
    [...(row?.children ?? [])].map((child) => child.tagName),
    ["TD", "TD"],
  );
  assert.equal(row?.querySelectorAll(".remote-caret").length, 1);
});

test("an empty page shows the page hint and an empty line shows the line hint", () => {
  const empty = mountView(docOf(paragraph()));
  assert.match(
    empty.dom.querySelector(".is-hint")?.getAttribute("data-hint") ?? "",
    /Start writing/,
  );
  const page = mountView(docOf(paragraph("text"), paragraph()), 7);
  const hint = page.dom.querySelector(".is-hint");
  assert.ok(hint === page.dom.lastElementChild);
  assert.match(hint?.getAttribute("data-hint") ?? "", /Type \//);
});
