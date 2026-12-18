import assert from "node:assert/strict";
import { test } from "node:test";
import { hashText } from "./folderState";
import { attributeWrite, editLanded } from "./writeAttribution";

const report = {
  v: 1,
  type: "file.changed",
  path: "Roadmap.md",
  baseVersion: 3,
  content: "Alpha2.\n\nBravo.\n\nCharlie2.\n",
  before: "Alpha.\n\nBravo.\n\nCharlie.\n",
} as const;

const byOf = (editId: string) => ({ chatId: "c", turnId: "t", editId });

test("a write nobody announced stays unattributed", () => {
  assert.deepEqual(attributeWrite(report, []), [report]);
});

test("a write holding two edits is split into one report per edit, each with the text it replaced", () => {
  const reports = attributeWrite(report, [
    { by: byOf("a"), diffs: [{ oldText: "Alpha.", newText: "Alpha2." }] },
    { by: byOf("c"), diffs: [{ oldText: "Charlie.", newText: "Charlie2." }] },
  ]);
  assert.deepEqual(
    reports.map((item) => [item.by?.editId, item.before, item.content]),
    [
      ["a", report.before, "Alpha2.\n\nBravo.\n\nCharlie.\n"],
      ["c", "Alpha2.\n\nBravo.\n\nCharlie.\n", report.content],
    ],
  );
});

test("a write that cannot be taken apart goes to the newest edit, and the others land with no change", () => {
  const reports = attributeWrite(report, [
    { by: byOf("a"), diffs: [{ oldText: "Alpha.", newText: "Alpha2." }] },
    { by: byOf("w"), diffs: [{ oldText: null, newText: report.content }] },
  ]);
  assert.deepEqual(reports, [
    { ...report, content: report.before, by: byOf("a") },
    { ...report, by: byOf("w") },
  ]);
});

test("a deletion has landed when its old text is gone from the write", () => {
  const cut = { oldText: "Bravo.\n\n", newText: "" };
  const before = "Alpha.\n\nBravo.\n\nCharlie.\n";
  assert.ok(editLanded(cut, { before, content: "Alpha.\n\nCharlie.\n" }));
  assert.ok(!editLanded(cut, { before, content: `${before}Delta.\n` }));
  assert.ok(!editLanded(cut, { content: "Alpha.\n\nCharlie.\n" }));
});

test("each split report is based on the text the report before it left", () => {
  const based = { ...report, baseSha256: hashText(report.before) };
  const reports = attributeWrite(based, [
    { by: byOf("a"), diffs: [{ oldText: "Alpha.", newText: "Alpha2." }] },
    { by: byOf("c"), diffs: [{ oldText: "Charlie.", newText: "Charlie2." }] },
  ]);
  assert.deepEqual(
    reports.map((item) => item.baseSha256),
    reports.map((item) => hashText(item.before ?? "")),
  );
});
