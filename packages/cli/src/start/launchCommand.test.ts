import assert from "node:assert/strict";
import { test } from "node:test";
import { launchCommand } from "./launchCommand";

test("CoNotes names itself the way it was started", () => {
  assert.equal(
    launchCommand({}, "/Users/ana/.npm/_npx/1a2b/node_modules/.bin/conotes"),
    "npx conotes",
  );
  assert.equal(
    launchCommand({ npm_command: "exec" }, "/tmp/x/conotes.mjs"),
    "npx conotes",
  );
  assert.equal(
    launchCommand(
      {},
      "C:\\Users\\ana\\AppData\\Local\\npm-cache\\_npx\\1a2b\\node_modules\\conotes\\dist\\conotes.mjs",
    ),
    "npx conotes",
  );
  assert.equal(launchCommand({}, "/opt/homebrew/bin/conotes"), "conotes");
  assert.equal(
    launchCommand(
      { npm_command: "run-script" },
      "/repo/packages/cli/dist/conotes.mjs",
    ),
    "conotes",
  );
});
