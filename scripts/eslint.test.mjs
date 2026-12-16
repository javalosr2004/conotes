import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";

const root = fileURLToPath(new URL("..", import.meta.url));
const eslint = new ESLint({ cwd: root });

async function problems(code, path) {
  const [result] = await eslint.lintText(code, { filePath: `${root}${path}` });
  return (result?.messages ?? []).map(
    (message) => `${message.ruleId}: ${message.message}`,
  );
}

test("comments are reported, except a bare disable-next-line", async () => {
  const found = await problems(
    [
      "// why this exists",
      "/** doc */",
      "export const a = 1;",
      "// @ts-expect-error",
      "// eslint-disable-next-line no-console -- because",
      "console.log(a);",
      "// eslint-disable-next-line no-console",
      "console.log(a);",
    ].join("\n"),
    "scripts/example.mjs",
  );
  assert.equal(
    found.filter((line) => line.startsWith("conotes/no-comments")).length,
    4,
  );
});

test("an unused disable directive is an error", async () => {
  const found = await problems(
    "// eslint-disable-next-line no-console\nexport const a = 1;\n",
    "scripts/example.mjs",
  );
  assert.ok(
    found.some((line) => line.includes("Unused eslint-disable directive")),
    found.join("\n"),
  );
});

test("module-level let is reported, top-level calls are allowed", async () => {
  const found = await problems(
    "let count = 0;\ncount += 1;\nconsole.info(count);\n",
    "scripts/example.mjs",
  );
  assert.deepEqual(
    found.filter((line) => line.startsWith("no-restricted-syntax")).length,
    1,
  );
});

test("imports stay inside the package and go through each package's index", async () => {
  const found = await problems(
    [
      'export type X = import("@conotes/core/src/x").Y;',
      'import fs = require("../../../core/src/index");',
      'import { schema } from "@conotes/core";',
      "export { fs, schema };",
    ].join("\n"),
    "packages/protocol/src/ids.ts",
  );
  const boundary = found.filter((line) =>
    line.startsWith("conotes/package-boundaries"),
  );
  assert.equal(boundary.length, 3, found.join("\n"));
});

test("server may not import runtime even if listed", async () => {
  const found = await problems(
    'import { x } from "@conotes/runtime";\nexport { x };\n',
    "packages/server/src/example.mjs",
  );
  assert.ok(
    found.some((line) => line.includes("may not depend on @conotes/runtime")),
    found.join("\n"),
  );
});

test("core never touches Node or the DOM", async () => {
  const found = await problems(
    'import { readFileSync } from "node:fs";\nexport const a = readFileSync;\nexport const b = document;\n',
    "packages/core/src/example.mjs",
  );
  assert.ok(
    found.some((line) => line.startsWith("no-restricted-imports")),
    found.join("\n"),
  );
  assert.ok(
    found.some((line) => line.startsWith("no-restricted-globals")),
    found.join("\n"),
  );
});
