import assert from "node:assert/strict";
import { test } from "node:test";
import { highlightParts, matchRanges } from "./Highlighted";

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

test("every word of the query is found wherever it appears, ignoring case", () => {
  assert.deepEqual(matchRanges("Seed library, seed swap", "seed lib"), [
    [0, 4],
    [14, 18],
    [5, 8],
  ]);
  assert.deepEqual(matchRanges("Tomatoes", ""), []);
});
