import assert from "node:assert/strict";
import { test } from "node:test";
import { EditNotices } from "./editNotices";

test("an edit call acts at its own notice, takes one already seen, and is never left waiting", async () => {
  const notices = new EditNotices(50);
  const order: string[] = [];
  const ending = notices.reached("edit_end", () => order.push("end"), 0);
  notices.noticed("start-1", "edit_start");
  order.push("notice start");
  notices.noticed("end-1", "edit_end");
  order.push("notice end");
  await ending;
  assert.deepEqual(order, ["notice start", "end", "notice end"]);
  assert.equal(
    await notices.reached("edit_start", () => "opened", "gave up"),
    "opened",
  );
  notices.noticed("start-2", "edit_start");
  notices.finished("start-2");
  const started = Date.now();
  assert.equal(
    await notices.reached("edit_start", () => "went ahead", "gave up"),
    "went ahead",
  );
  assert.ok(Date.now() - started >= 45);
  const left = notices.reached("edit_end", () => "ended", "gave up");
  notices.release();
  assert.equal(await left, "gave up");
  assert.equal(
    await notices.reached("edit_end", () => "ended", "gave up"),
    "gave up",
  );
});
