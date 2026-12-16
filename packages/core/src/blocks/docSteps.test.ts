import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { Transform } from "prosemirror-transform";
import { ReplaceStep } from "prosemirror-transform";
import { readPage } from "../markdown/pageFile";
import { docArbitrary } from "../markdown/testing/docArbitrary";
import { stepsBetween } from "./docSteps";

function applied(from: Parameters<typeof stepsBetween>[0], to: typeof from) {
  const transform = new Transform(from);
  for (const step of stepsBetween(from, to)) transform.step(step);
  return transform.doc;
}

test("the steps between two documents turn the first into the second", () => {
  fc.assert(
    fc.property(docArbitrary, docArbitrary, (from, to) => {
      assert.ok(applied(from, to).eq(to));
    }),
  );
});

test("a change inside a paragraph replaces only the changed words", () => {
  const from = readPage("First: Ship it.\n\nAgain: Ship it.\n").markdown.doc;
  const to = readPage("First: Ship it.\n\nLater, after review: Ship it.\n")
    .markdown.doc;
  const steps = stepsBetween(from, to);
  assert.equal(steps.length, 1);
  const step = steps[0];
  assert.ok(step instanceof ReplaceStep);
  assert.equal(from.textBetween(step.from, step.to), "Again");
  assert.ok(applied(from, to).eq(to));
});
