import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown } from "@conotes/core";
import { keptLines } from "./keptLines";

test("a line break typed in a comment stays a line break", () => {
  const { doc } = parseMarkdown(keptLines("Is this right?\nIt looks old."));
  const kinds: string[] = [];
  doc.firstChild?.forEach((node) => kinds.push(node.type.name));
  assert.deepEqual(kinds, ["text", "hard_break", "text"]);
});

test("paragraphs and code keep their own lines", () => {
  const code =
    "Try this:\n\n```js\nconst a = 1;\nconst b = 2;\n```\n\nThen stop.";
  assert.equal(keptLines(code), code);
});
