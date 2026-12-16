import assert from "node:assert/strict";
import { test } from "node:test";
import { ignoreRule } from "./ignoreRule";

test("hidden files and folders are always ignored", () => {
  const ignored = ignoreRule([]);
  assert.equal(ignored(".conotes", true), true);
  assert.equal(ignored(".conotes/log/a.jsonl", false), true);
  assert.equal(ignored("Notes/.env", false), true);
  assert.equal(ignored("Notes/Plan.md", false), false);
});

test("both ignore files add their rules", () => {
  const ignored = ignoreRule(["node_modules/\n*.log\n", "drafts/\n"]);
  assert.equal(ignored("node_modules", true), true);
  assert.equal(ignored("app/node_modules", true), true);
  assert.equal(ignored("build.log", false), true);
  assert.equal(ignored("drafts", true), true);
  assert.equal(ignored("Plan.md", false), false);
});

test("a folder rule matches folders, not files of the same name", () => {
  const ignored = ignoreRule(["out/\n"]);
  assert.equal(ignored("out", true), true);
  assert.equal(ignored("out", false), false);
  assert.equal(ignored("out/report.md", false), true);
});

test("negated rules bring a path back", () => {
  const ignored = ignoreRule(["*.csv\n!keep.csv\n"]);
  assert.equal(ignored("data.csv", false), true);
  assert.equal(ignored("keep.csv", false), false);
});
