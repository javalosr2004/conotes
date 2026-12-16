import assert from "node:assert/strict";
import { test } from "node:test";
import { heldTextBudget, heldTextLimit, KnownFiles } from "./knownFiles";

function file(text: string | null, hash = "h") {
  return { hash, version: null, id: null, text };
}

function heldOf(known: KnownFiles, paths: readonly string[]): number {
  return paths.reduce(
    (total, path) => total + (known.get(path)?.text?.length ?? 0),
    0,
  );
}

test("a plain file over the limit keeps its hash but not its text, and a page keeps both", () => {
  const known = new KnownFiles();
  const big = "x".repeat(heldTextLimit + 1);
  known.set("export.csv", file(big, "csv"));
  known.set("Plan.md", file(big, "plan"));
  known.set("notes.txt", file("small"));
  assert.deepEqual(known.get("export.csv"), file(null, "csv"));
  assert.equal(known.get("Plan.md")?.text, big);
  assert.equal(known.get("notes.txt")?.text, "small");
});

test("plain files' text stays within the budget, the least recently changed going first, and pages are never dropped", () => {
  const known = new KnownFiles();
  const count = heldTextBudget / heldTextLimit;
  const paths = Array.from({ length: count + 2 }, (_, at) => `log-${at}.txt`);
  const page = "p".repeat(heldTextLimit * 2);
  known.set("Plan.md", file(page));
  for (const path of paths.slice(0, count)) {
    known.set(path, file(path.padEnd(heldTextLimit, "x"), path));
  }
  assert.equal(heldOf(known, paths), heldTextBudget);
  known.set("log-0.txt", file("log-0.txt".padEnd(heldTextLimit, "y")));
  known.set(paths[count] ?? "", file("z".repeat(heldTextLimit)));
  assert.equal(known.get("log-1.txt")?.text, null);
  assert.equal(known.get("log-1.txt")?.hash, "log-1.txt");
  assert.notEqual(known.get("log-0.txt")?.text, null);
  assert.notEqual(known.get("log-2.txt")?.text, null);
  assert.equal(known.get("Plan.md")?.text, page);
  assert.ok(heldOf(known, paths) <= heldTextBudget);

  known.delete("log-2.txt");
  known.set(paths[count + 1] ?? "", file("w".repeat(heldTextLimit)));
  assert.notEqual(known.get("log-3.txt")?.text, null);
  assert.equal(known.get("log-2.txt"), undefined);
  assert.ok(heldOf(known, paths) <= heldTextBudget);
});
