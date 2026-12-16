import { test } from "node:test";
import assert from "node:assert/strict";
import {
  commentLines,
  fileProblems,
  lineLimit,
  markdownAllowed,
} from "./rules.mjs";

const noFiles = () => false;

test("finds line, block, doc and directive comments in TypeScript", () => {
  const text = [
    '/// <reference types="node" />',
    "const a = 1; // trailing",
    "/** doc */",
    "export function f(): void {}",
    "// @ts-expect-error",
    "const b: number = 'x';",
    "/* eslint-disable */",
  ].join("\n");
  assert.deepEqual(commentLines("a.ts", text), [1, 2, 3, 5, 7]);
});

test("ignores comment markers inside strings, templates, regexes and JSX text", () => {
  const text = [
    'const url = "https://example.com";',
    "const single = '/* not a comment */';",
    "const template = `a // b ${url} /* c */`;",
    "const pattern = /\\/\\/ path/g;",
    "const division = 4 / 2 / 1;",
    "export const view = <p>see http://example.com // here</p>;",
    "export const lead = <p>// starts with slashes</p>;",
  ].join("\n");
  assert.deepEqual(commentLines("a.tsx", text), []);
});

test("finds comments inside template expressions and JSX braces", () => {
  const text = [
    "const t = `${1 /* inner */}`;",
    "export const v = <div>{/* hidden */}</div>;",
  ].join("\n");
  assert.deepEqual(commentLines("a.tsx", text), [1, 2]);
});

test("allows a shebang in scripts", () => {
  assert.deepEqual(
    commentLines("bin.mjs", "#!/usr/bin/env node\nrun();\n"),
    [],
  );
});

test("finds CSS comments but not slashes in strings or urls", () => {
  const text = [
    ".a { background: url(https://example.com/x.png); }",
    '.b::after { content: "/* no */"; }',
    "/* yes */",
    ".c { color: red; } /* also */",
  ].join("\n");
  assert.deepEqual(commentLines("a.css", text), [3, 4]);
});

test("finds HTML comments and comments inside script and style", () => {
  const text = [
    "<!doctype html>",
    '<a title="<!-- not -->">x</a>',
    "<!-- yes -->",
    "<style>",
    "a { color: red; } /* css */",
    "</style>",
    "<script>",
    'const s = "//"; // js',
    "</script>",
  ].join("\n");
  assert.deepEqual(commentLines("index.html", text), [3, 5, 8]);
});

test("finds YAML comments outside quotes and block scalars", () => {
  const text = [
    "# top",
    'name: "a # b"',
    "other: 'it''s # fine'",
    "run: |",
    '  echo "#" # part of the script',
    "  # also part of the script",
    "after: value # trailing",
    "url: http://example.com/#anchor",
  ].join("\n");
  assert.deepEqual(commentLines("ci.yml", text), [1, 7]);
});

test("allows Markdown only for the two documents and fixtures", () => {
  assert.equal(markdownAllowed("ARCHITECTURE.md"), true);
  assert.equal(markdownAllowed("HANDOFF.md"), true);
  assert.equal(markdownAllowed("e2e/fixtures/team/Welcome.md"), true);
  assert.equal(markdownAllowed("bench/fixtures/long.md"), true);
  assert.equal(markdownAllowed("packages/core/NOTES.md"), false);
  assert.equal(markdownAllowed("docs/HANDOFF.md"), false);
});

test("rejects README, AGENTS and CLAUDE files", () => {
  for (const path of ["README.md", "packages/web/AGENTS.md", "CLAUDE.md"]) {
    assert.equal(fileProblems(path, "x", noFiles).length, 1);
  }
});

test("applies line limits by kind of file", () => {
  assert.equal(lineLimit("packages/core/src/a.ts"), 500);
  assert.equal(lineLimit("packages/web/src/App.tsx"), 500);
  assert.equal(lineLimit("packages/core/src/a.test.ts"), 800);
  assert.equal(lineLimit("e2e/journeys/shell.spec.ts"), 800);
  assert.equal(lineLimit("packages/web/src/app.css"), 800);
  assert.equal(lineLimit("e2e/fixtures/team/script.ts"), null);
  assert.equal(lineLimit("packages/web/public/favicon.svg"), null);
  const long = "x\n".repeat(501);
  assert.match(fileProblems("a.ts", long, noFiles)[0] ?? "", /501 lines/);
  assert.deepEqual(fileProblems("a.ts", "x\n".repeat(500), noFiles), []);
});

test("requires a benchmark for each hot file", () => {
  const path = "packages/core/src/markdown/parse.hot.ts";
  assert.match(
    fileProblems(path, "", noFiles)[0] ?? "",
    /bench\/parse\.bench\.ts/,
  );
  const exists = (candidate) => candidate === "bench/parse.bench.ts";
  assert.deepEqual(fileProblems(path, "", exists), []);
});

test("a bare less-than sign in HTML text does not hide later comments", () => {
  const text = "<p>1 < 2 it's</p>\n<!-- c -->\n<p>it's</p>";
  assert.deepEqual(commentLines("index.html", text), [2]);
});

test("detects Markdown regardless of case and in .markdown and .mdx", () => {
  for (const path of ["NOTES.MD", "a/b.mdx", "c/d.markdown", "Readme.MD"]) {
    assert.equal(fileProblems(path, "x", noFiles).length, 1, path);
  }
  assert.match(fileProblems("Readme.MD", "x", noFiles)[0] ?? "", /not allowed/);
  assert.deepEqual(
    fileProblems("e2e/fixtures/team/Notes.MD", "x", noFiles),
    [],
  );
});

test("limits scripts to 500 lines and leaves declaration files alone", () => {
  assert.equal(lineLimit("scripts/rules.mjs"), 500);
  assert.equal(lineLimit("eslint.config.js"), 500);
  assert.equal(lineLimit("packages/web/src/env.d.ts"), null);
});
