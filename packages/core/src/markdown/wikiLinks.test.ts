import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown } from "./parse.hot";
import { serializeDoc, writeMarkdown } from "./pageFile";
import { wikiHref, wikiTarget } from "./wikiLinks";

test("wiki targets encode spaces, unicode, paths and heading fragments", () => {
  for (const target of [
    "Plan",
    "Folder/日本語#A heading",
    "#Heading",
    "Note#^block",
  ]) {
    assert.equal(wikiTarget(wikiHref(target)), target);
  }
  assert.equal(wikiTarget("https://example.com"), null);
  assert.equal(wikiTarget("wikilink:%ZZ"), null);
});

test("wiki links and embeds survive serialization and surrounding edits", () => {
  for (const syntax of [
    "[[Plan]]",
    "[[Plan|alias]]",
    "[[Plan#Heading]]",
    "![[diagram.png]]",
    "![[Note]]",
    "![[Note#Heading|label]]",
  ]) {
    const source = parseMarkdown(`Before ${syntax} after`);
    const paragraph = source.doc.firstChild;
    assert.equal(paragraph?.type.name, "paragraph");
    const middle = paragraph.child(1);
    assert.equal(middle.type.name, syntax.startsWith("!") ? "image" : "text");
    const href: unknown = syntax.startsWith("!")
      ? middle.attrs.src
      : middle.marks[0]?.attrs.href;
    assert.equal(typeof href === "string" && wikiTarget(href) !== null, true);
    assert.equal(serializeDoc(source.doc).trim(), `Before ${syntax} after`);
    const edited = source.doc.type.create(
      null,
      paragraph.type.create(null, [
        paragraph.type.schema.text("Changed "),
        ...Array.from({ length: paragraph.childCount - 1 }, (_, index) =>
          paragraph.child(index + 1),
        ),
      ]),
    );
    assert.equal(
      writeMarkdown(source, edited).trim(),
      `Changed ${syntax} after`,
    );
  }
});

test("wiki aliases in tables retain escaped pipes when rewritten", () => {
  const text =
    "| Link |\n| --- |\n| [[Plan\\|alias]] and ![[image.png\\|picture]] |";
  const doc = parseMarkdown(text).doc;
  assert.equal(doc.firstChild?.type.name, "table");
  const output = serializeDoc(doc);
  assert.match(output, /\[\[Plan\\\|alias\]\]/);
  assert.match(output, /!\[\[image.png\\\|picture\]\]/);
  assert.ok(parseMarkdown(output).doc.eq(doc));
});

test("wiki syntax stays literal inside code and escaped text", () => {
  for (const text of [
    "`[[Plan]]`",
    "```\n![[Note]]\n```",
    "\\[\\[Plan\\]\\]",
  ]) {
    const doc = parseMarkdown(text).doc;
    doc.descendants((node) => {
      assert.equal(node.type.name === "image", false);
      assert.equal(
        node.marks.some((mark) => mark.type.name === "link"),
        false,
      );
    });
  }
});

test("standalone wiki targets retain their inline representation", () => {
  assert.equal(
    parseMarkdown("![[beds.svg]]").doc.firstChild?.firstChild?.type.name,
    "image",
  );
  assert.equal(
    parseMarkdown("[[Garden.md]]").doc.firstChild?.firstChild?.marks[0]?.type
      .name,
    "link",
  );
});

test("wiki aliases preserve formatting across serialization", () => {
  for (const text of [
    "[[Plan|a **bold** label]]",
    "[[Plan|**Plan**]]",
    "[[Some_note]]",
    "[[Plan|a \\*literal\\* label]]",
  ]) {
    const doc = parseMarkdown(text).doc;
    const written = serializeDoc(doc);
    assert.ok(parseMarkdown(written).doc.eq(doc), written);
  }
});

test("adjacent wikilinks keep separate labels even with the same target", () => {
  for (const text of [
    "[[Plan|first]][[Plan|second]][[Plan|third]]",
    "[[Plan]][[Plan]] [[Plan|one **two**]][[Plan|one **two**]]",
  ]) {
    const doc = parseMarkdown(text).doc;
    assert.equal(serializeDoc(doc).trim(), text);
    assert.ok(parseMarkdown(serializeDoc(doc)).doc.eq(doc));
  }
});
