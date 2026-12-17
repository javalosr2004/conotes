import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { workspaceDependencies } from "../eslint.config.js";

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

test("a package imports another only if its package.json lists it", async () => {
  const found = await problems(
    'import { x } from "@conotes/runtime";\nexport { x };\n',
    "packages/server/src/example.mjs",
  );
  assert.ok(
    found.some((line) =>
      line.includes("@conotes/runtime is not listed in @conotes/server"),
    ),
    found.join("\n"),
  );
});

const architecture = {
  protocol: [],
  core: ["protocol"],
  editor: ["core"],
  web: ["editor"],
  disk: [],
  server: ["core", "disk"],
  runtime: ["core", "disk"],
  cli: ["server", "runtime"],
  e2e: ["cli"],
  bench: ["core"],
};

function reachable(graph, from) {
  const found = new Set();
  const visit = (name) => {
    for (const next of graph[name] ?? []) {
      if (!found.has(next)) {
        found.add(next);
        visit(next);
      }
    }
  };
  visit(from);
  return found;
}

function directionProblems(graph) {
  const problems = [];
  for (const [name, dependencies] of Object.entries(graph)) {
    if (!(name in architecture))
      problems.push(`${name} is not in the architecture`);
    for (const dependency of dependencies) {
      if (!reachable(architecture, name).has(dependency))
        problems.push(`${name} may not depend on ${dependency}`);
    }
  }
  for (const [a, b] of [
    ["server", "runtime"],
    ["runtime", "server"],
  ]) {
    if (reachable(graph, a).has(b)) problems.push(`${a} reaches ${b}`);
  }
  return problems;
}

test("package.json dependencies follow the architecture's direction", () => {
  assert.deepEqual(directionProblems(workspaceDependencies), []);
  assert.deepEqual(
    Object.keys(workspaceDependencies).sort(),
    Object.keys(architecture).sort(),
  );
});

test("a dependency against the direction is a problem", () => {
  assert.deepEqual(
    directionProblems({ ...architecture, server: ["core", "runtime"] }),
    ["server may not depend on runtime", "server reaches runtime"],
  );
  assert.deepEqual(directionProblems({ ...architecture, core: ["editor"] }), [
    "core may not depend on editor",
  ]);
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
