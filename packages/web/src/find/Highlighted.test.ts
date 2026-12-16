import assert from "node:assert/strict";
import { test } from "node:test";
import { highlightParts } from "./Highlighted";

test("matches become marked parts, in order and without overlap", () => {
  assert.deepEqual(highlightParts("grow tomatoes", [[5, 9]]), [
    { text: "grow ", marked: false },
    { text: "toma", marked: true },
    { text: "toes", marked: false },
  ]);
  assert.deepEqual(
    highlightParts("abcabc", [
      [3, 6],
      [0, 2],
      [1, 4],
    ]).map((part) => part.text),
    ["ab", "ca", "bc"],
  );
  assert.deepEqual(highlightParts("abc", [[2, 10]]).at(-1), {
    text: "c",
    marked: true,
  });
});
