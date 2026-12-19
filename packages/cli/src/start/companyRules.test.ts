import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { localAgentsOnly } from "./companyRules";

test("a company's file keeps agents local, and a broken one does too", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-policy-"));
  t.after(() => rm(folder, { recursive: true }));
  t.mock.method(console, "error", () => undefined);
  const path = join(folder, "policy.json");
  assert.equal(localAgentsOnly(path), false);
  for (const [source, expected] of [
    ['{"localAgentsOnly":true}', true],
    ['{"localAgentsOnly":false}', false],
    ["{", true],
    ["{}", true],
  ] as const) {
    await writeFile(path, source);
    assert.equal(localAgentsOnly(path), expected, source);
  }
});
