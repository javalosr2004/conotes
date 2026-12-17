import assert from "node:assert/strict";
import { test } from "node:test";
import { browserZone } from "./scheduleChoice";

test("a new job starts in the browser's time zone, or UTC when the server would refuse it", () => {
  assert.equal(browserZone("America/Los_Angeles"), "America/Los_Angeles");
  assert.equal(browserZone("Not/A_Zone"), "UTC");
  assert.equal(browserZone(""), "UTC");
  assert.equal(browserZone(), Intl.DateTimeFormat().resolvedOptions().timeZone);
});
