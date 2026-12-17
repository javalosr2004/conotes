import assert from "node:assert/strict";
import { test } from "node:test";
import { freeWorkspaceName, workspaceNameKey } from "./workspaceNames";

test("names match ignoring case and surrounding spaces", () => {
  assert.equal(workspaceNameKey("  Notes "), workspaceNameKey("notes"));
  assert.notEqual(workspaceNameKey("Notes 2"), workspaceNameKey("Notes"));
});

test("a taken name gets the next free number", () => {
  assert.equal(freeWorkspaceName("Notes", []), "Notes");
  assert.equal(freeWorkspaceName(" Notes ", ["notes"]), "Notes 2");
  assert.equal(
    freeWorkspaceName("Notes", ["Notes", "NOTES 2", "Notes 4"]),
    "Notes 3",
  );
});
