import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown } from "@conotes/core";
import { findText } from "./docText";

test("markdown that spans blocks finds the text of all of them", () => {
  const { doc } = parseMarkdown(
    "## Q1\n\n- Ship the **editor**.\n\nThen the chat.\n\nLater.\n",
  );
  const range = findText(doc, "- Ship the **editor**.\n\nThen the chat.");
  assert.ok(range);
  assert.equal(
    doc.textBetween(range.from, range.to, "\n"),
    "Ship the editor.\nThen the chat.",
  );
});

test("markdown that matches nowhere as a whole falls back to its first line", () => {
  const { doc } = parseMarkdown("Ship the editor.\n\nThen the chat.\n");
  const range = findText(doc, "Ship the editor.\n\nThen comments.");
  assert.ok(range);
  assert.equal(doc.textBetween(range.from, range.to), "Ship the editor.");
});
