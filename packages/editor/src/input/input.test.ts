import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown, schema } from "@conotes/core";
import { TextSelection } from "prosemirror-state";
import {
  docOf,
  mountView,
  n,
  paragraph,
  pressKey,
  typeText,
} from "../testing/dom";

function typed(text: string): ReturnType<typeof mountView> {
  const view = mountView(docOf(paragraph()), 1);
  typeText(view, text);
  return view;
}

test("hashes and a space make a heading of that level", () => {
  const view = typed("## Plan");
  const block = view.state.doc.firstChild;
  assert.equal(block?.type, n.heading);
  assert.equal(block.attrs.level, 2);
  assert.equal(block.textContent, "Plan");
});

test("list markers wrap the line in a list", () => {
  assert.equal(typed("- a").state.doc.firstChild?.type, n.bullet_list);
  const ordered = typed("3. a").state.doc.firstChild;
  assert.equal(ordered?.type, n.ordered_list);
  assert.equal(ordered.attrs.order, 3);
});

test("a box marker makes a task item, checked or not", () => {
  const open = typed("[ ] milk").state.doc.firstChild;
  assert.equal(open?.type, n.bullet_list);
  assert.equal(open.firstChild?.attrs.checked, false);
  assert.equal(open.textContent, "milk");
  const done = typed("- [x] eggs").state.doc.firstChild;
  assert.equal(done?.firstChild?.attrs.checked, true);
  assert.equal(done.textContent, "eggs");
});

test("a box marker inside a list item checks that item", () => {
  const view = typed("- ");
  typeText(view, "[ ] bread");
  const list = view.state.doc.firstChild;
  assert.equal(list?.childCount, 1);
  assert.equal(list.firstChild?.attrs.checked, false);
  assert.equal(list.textContent, "bread");
});

function itemsOf(view: ReturnType<typeof mountView>): string[] {
  const items: string[] = [];
  view.state.doc.forEach((list) => {
    list.forEach((item) => {
      const checked: unknown = item.attrs.checked;
      const kind =
        typeof checked === "boolean"
          ? `task:${String(checked)}`
          : list.type.name;
      items.push(`${kind} ${item.textContent}`);
      assert.equal(item.firstChild?.type.name, "paragraph", "no nested list");
    });
  });
  return items;
}

test("a bullet marker in a fresh list item keeps the item instead of nesting", () => {
  const view = typed("- first");
  pressKey(view, "Enter");
  typeText(view, "- second");
  assert.deepEqual(itemsOf(view), ["bullet_list first", "bullet_list second"]);
});

test("a number marker in a fresh ordered item keeps one list", () => {
  const view = typed("1. one");
  pressKey(view, "Enter");
  typeText(view, "2. two");
  assert.deepEqual(itemsOf(view), ["ordered_list one", "ordered_list two"]);
});

test("a box marker in a bullet item turns that item into a task", () => {
  const view = typed("- first");
  pressKey(view, "Enter");
  typeText(view, "[ ] todo");
  assert.deepEqual(itemsOf(view), ["bullet_list first", "task:false todo"]);
});

test("a bullet marker in a task item turns it back into a bullet", () => {
  const view = typed("[x] done");
  pressKey(view, "Enter");
  typeText(view, "- plain");
  assert.deepEqual(itemsOf(view), ["task:true done", "bullet_list plain"]);
});

test("a box marker in a heading item makes a plain task", () => {
  const view = typed("- ");
  typeText(view, "## big");
  const start = view.state.selection.from - 3;
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, start)),
  );
  typeText(view, "[ ] ");
  assert.deepEqual(itemsOf(view), ["task:false big"]);
});

test("changing one item's list kind splits the list and changing back rejoins it", () => {
  const item = (text: string) => n.list_item.create(null, paragraph(text));
  const list = n.bullet_list.create(null, [item("a"), item("b"), item("c")]);
  const view = mountView(docOf(list), 8);
  typeText(view, "1. ");
  assert.deepEqual(itemsOf(view), [
    "bullet_list a",
    "ordered_list b",
    "bullet_list c",
  ]);
  typeText(view, "- ");
  assert.deepEqual(itemsOf(view), [
    "bullet_list a",
    "bullet_list b",
    "bullet_list c",
  ]);
  assert.equal(view.state.doc.childCount, 1);
});

test("a quote marker wraps the line in a quote", () => {
  assert.equal(typed("> said").state.doc.firstChild?.type, n.blockquote);
});

test("a code fence makes a code block with its language", () => {
  const block = typed("```ts ").state.doc.firstChild;
  assert.equal(block?.type, n.code_block);
  assert.equal(block.attrs.language, "ts");
});

test("three dashes make a divider and a fresh line after it", () => {
  const doc = typed("---").state.doc;
  assert.equal(doc.child(0).type, n.horizontal_rule);
  assert.equal(doc.child(1).type, n.paragraph);
});

test("Markdown emphasis becomes marks without its delimiters", () => {
  const cases: [string, string, string][] = [
    ["a **bold**", "strong", "bold"],
    ["a *it*", "em", "it"],
    ["a _it_", "em", "it"],
    ["a ~~gone~~", "strike", "gone"],
    ["a `x = 1`", "code", "x = 1"],
  ];
  for (const [input, mark, text] of cases) {
    const block = typed(input).state.doc.firstChild;
    assert.equal(block?.textContent, `a ${text}`, input);
    const marked = block.lastChild;
    assert.equal(marked?.text, text, input);
    assert.ok(schema.marks[mark]?.isInSet(marked.marks), input);
  }
});

test("snake_case and a lone star stay plain text", () => {
  const block = typed("my_var_name and 2 * 3 * 4").state.doc.firstChild;
  assert.equal(block?.textContent, "my_var_name and 2 * 3 * 4");
  assert.equal(block.firstChild?.marks.length, 0);
});

test("typing after a mark rule is not marked", () => {
  const block = typed("**b** after").state.doc.firstChild;
  assert.equal(block?.lastChild?.text, " after");
  assert.equal(block.lastChild.marks.length, 0);
});

test("Tab indents a list item under its sibling and Shift-Tab brings it back", () => {
  const list = n.bullet_list.create(null, [
    n.list_item.create(null, paragraph("one")),
    n.list_item.create(null, paragraph("two")),
  ]);
  const view = mountView(docOf(list), 10);
  assert.equal(pressKey(view, "Tab"), true);
  const outer = view.state.doc.firstChild;
  assert.equal(outer?.childCount, 1);
  assert.equal(outer.firstChild?.lastChild?.type, n.bullet_list);
  assert.equal(pressKey(view, "Tab", true), true);
  assert.equal(view.state.doc.firstChild?.childCount, 2);
});

test("Tab moves between table cells", () => {
  const row = (text: string) =>
    n.table_row.create(null, [
      n.table_cell.create(null, schema.text(`${text}1`)),
      n.table_cell.create(null, schema.text(`${text}2`)),
    ]);
  const view = mountView(docOf(n.table.create(null, [row("a"), row("b")])), 3);
  assert.equal(view.state.selection.$from.parent.textContent, "a1");
  assert.equal(pressKey(view, "Tab"), true);
  assert.equal(view.state.selection.$from.parent.textContent, "a2");
  assert.equal(pressKey(view, "Tab", true), true);
  assert.equal(view.state.selection.$from.parent.textContent, "a1");
});

test("Tab and Shift-Tab that cannot apply in a list let focus move on", () => {
  const list = n.bullet_list.create(null, [
    n.list_item.create(null, paragraph("one")),
    n.list_item.create(null, paragraph("two")),
  ]);
  const view = mountView(docOf(list), 3);
  const before = view.state.doc;
  assert.equal(pressKey(view, "Tab"), false, "the first item cannot sink");
  assert.equal(pressKey(view, "Tab", true), false, "a top item is not lifted");
  assert.ok(view.state.doc.eq(before));
});

test("Shift-Tab in the first table cell lets focus move back", () => {
  const row = n.table_row.create(null, [
    n.table_cell.create(null, schema.text("a")),
    n.table_cell.create(null, schema.text("b")),
  ]);
  const view = mountView(docOf(n.table.create(null, [row])), 3);
  assert.equal(pressKey(view, "Tab", true), false);
});

test("Tab in plain text is left to the browser to move focus", () => {
  const view = mountView(docOf(paragraph("text")), 2);
  assert.equal(pressKey(view, "Tab"), false);
  assert.equal(view.state.doc.textContent, "text");
});

test("Enter on a task item starts an unchecked task", () => {
  const list = n.bullet_list.create(null, [
    n.list_item.create({ checked: true }, paragraph("done")),
  ]);
  const view = mountView(docOf(list), 7);
  assert.equal(pressKey(view, "Enter"), true);
  const items = view.state.doc.firstChild;
  assert.equal(items?.childCount, 2);
  assert.equal(items.child(1).attrs.checked, false);
});

test("Home and End move to the line's edges on every platform", () => {
  const view = mountView(docOf(paragraph("a line")), 3);
  const selection = view.dom.ownerDocument.getSelection();
  assert.ok(selection);
  const moves: string[] = [];
  Object.defineProperty(selection, "modify", {
    configurable: true,
    value: (alter: string, direction: string, granularity: string) => {
      moves.push(`${alter} ${direction} ${granularity}`);
    },
  });
  assert.equal(pressKey(view, "End"), true);
  assert.equal(pressKey(view, "Home", true), true);
  assert.deepEqual(moves, [
    "move forward lineboundary",
    "extend backward lineboundary",
  ]);
});

test("typing wiki syntax makes inline links and embeds without linking the next word", () => {
  const view = typed("See [[Garden|plan]] or ![[beds.svg]] today");
  const line = view.state.doc.firstChild;
  assert.ok(line);
  assert.equal(line.child(1).marks[0]?.attrs.href, "wikilink:Garden");
  assert.equal(line.child(1).text, "plan");
  assert.equal(line.child(2).marks.length, 0);
  assert.equal(line.child(3).attrs.src, "wikilink:beds.svg");
  assert.equal(line.lastChild?.text, " today");
});

test("a typed Markdown link or picture becomes one, and typing goes on after it", () => {
  const view = mountView(docOf(paragraph()), 1);
  typeText(view, "See [the **big** garden](Garden.md) now ![beds](beds.svg)");
  const { doc } = parseMarkdown(
    "See [the **big** garden](Garden.md) now ![beds](beds.svg)",
  );
  assert.deepEqual(view.state.doc.toJSON(), doc.toJSON());
});

test("typing adjacent aliases keeps each wikilink separate", () => {
  const source = "[[Plan|first]][[Plan|second]][[Plan|third]]";
  const { doc } = typed(source).state;
  assert.equal(doc.firstChild?.childCount, 3);
  assert.ok(doc.eq(parseMarkdown(source).doc));
});
