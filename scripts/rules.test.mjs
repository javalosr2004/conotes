import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cssCommentLines,
  fileProblems,
  lineLimit,
  markdownAllowed,
} from "./rules.mjs";

test("finds CSS comments but not comment markers inside strings", () => {
  const text = [
    '.a::after { content: "/* no */"; }',
    "/* yes",
    "   still the same comment */",
    ".b { color: red; } /* also */",
    ".c { content: 'it\\'s /* fine */'; }",
  ].join("\n");
  assert.deepEqual(cssCommentLines(text), [2, 4]);
});

test("allows Markdown only for the three documents and fixtures", () => {
  assert.equal(markdownAllowed("ARCHITECTURE.md"), true);
  assert.equal(markdownAllowed("HANDOFF.md"), true);
  assert.equal(markdownAllowed("README.md"), true);
  assert.equal(markdownAllowed("packages/cli/README.md"), false);
  assert.equal(markdownAllowed("e2e/fixtures/team/Welcome.md"), true);
  assert.equal(markdownAllowed("bench/fixtures/long.md"), true);
  assert.equal(markdownAllowed("packages/core/NOTES.md"), false);
  assert.equal(markdownAllowed("docs/HANDOFF.md"), false);
});

test("treats Markdown extensions case-insensitively, including .markdown and .mdx", () => {
  const paths = [
    "AGENTS.md",
    "NOTES.MD",
    "Readme.MD",
    "a/b.mdx",
    "c/d.markdown",
  ];
  for (const path of paths)
    assert.equal(fileProblems(path, "x").length, 1, path);
  assert.deepEqual(fileProblems("e2e/fixtures/team/Notes.MD", "x"), []);
});

test("applies line limits by kind of file", () => {
  assert.equal(lineLimit("packages/core/src/a.ts"), 500);
  assert.equal(lineLimit("packages/web/src/App.tsx"), 500);
  assert.equal(lineLimit("scripts/rules.mjs"), 500);
  assert.equal(lineLimit("eslint.config.js"), 500);
  assert.equal(lineLimit("packages/core/src/a.test.ts"), 800);
  assert.equal(lineLimit("e2e/journeys/shell.spec.ts"), 800);
  assert.equal(lineLimit("packages/web/src/app.css"), 800);
  assert.equal(lineLimit("packages/web/src/env.d.ts"), null);
  assert.equal(lineLimit("e2e/fixtures/team/script.ts"), null);
  assert.equal(lineLimit("packages/web/public/favicon.svg"), null);
  assert.match(fileProblems("a.ts", "x\n".repeat(501))[0] ?? "", /501 lines/);
  assert.deepEqual(fileProblems("a.ts", "x\n".repeat(500)), []);
});
