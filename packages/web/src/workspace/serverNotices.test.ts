import assert from "node:assert/strict";
import { test } from "node:test";
import { errorNotice, goneNotice } from "./serverNotices";

const pageId = "00000000-0000-4000-8000-00000000000a";

test("an error says what failed and what to do next", () => {
  assert.deepEqual(
    errorNotice({
      v: 1,
      type: "error",
      code: "not-found",
      message: "No such page",
      request: "page.rename",
    }),
    {
      title: "Could not rename the page",
      detail:
        "No such page. It may have been moved or deleted. Check the sidebar.",
    },
  );
  assert.equal(
    errorNotice({
      v: 1,
      type: "error",
      code: "server-error",
      message: "Something went wrong",
    })?.title,
    "Could not finish that",
  );
});

test("a page that lost its tab is recovered quietly", () => {
  assert.equal(
    errorNotice({
      v: 1,
      type: "error",
      code: "not-subscribed",
      message: "Lost",
      pageId,
    }),
    null,
  );
});

test("a deleted page says where unsaved edits went", () => {
  const gone = {
    v: 1,
    type: "page.gone",
    pageId,
    title: "Plan",
    reason: "deleted",
    keptInTrash: true,
  } as const;
  assert.match(goneNotice(gone).title, /“Plan” was deleted outside CoNotes/);
  assert.match(goneNotice(gone).detail, /Trash/);
  assert.match(
    goneNotice({ ...gone, keptInTrash: false }).detail,
    /already been saved/,
  );
  assert.match(
    goneNotice({ ...gone, reason: "trashed" }).title,
    /in the trash/,
  );
  assert.match(
    goneNotice({ ...gone, reason: "unshared" }).title,
    /no longer shared with you/,
  );
});
