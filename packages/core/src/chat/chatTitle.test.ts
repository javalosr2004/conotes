import assert from "node:assert/strict";
import { test } from "node:test";
import { chatTitleFrom } from "./chatTitle";

test("a chat is titled by the first line of what started it", () => {
  assert.equal(
    chatTitleFrom("  Fix the roadmap \nand more"),
    "Fix the roadmap",
  );
  assert.equal(chatTitleFrom("x".repeat(100)), "x".repeat(80));
  assert.equal(chatTitleFrom("\nsecond line"), null);
  assert.equal(chatTitleFrom("   "), null);
});
