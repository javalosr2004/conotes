import assert from "node:assert/strict";
import { test } from "node:test";
import { canCommentAs, canEditAs, lowerRole, roleOnPage } from "./access";

test("the nearest rule up the tree wins over rules further up and the workspace role", () => {
  const access = {
    role: "editor" as const,
    pages: [
      { pageId: "roadmap", role: "viewer" as const },
      { pageId: "q1", role: "commenter" as const },
    ],
  };
  assert.equal(roleOnPage(access, ["q1", "roadmap"]), "commenter");
  assert.equal(roleOnPage(access, ["notes", "roadmap"]), "viewer");
  assert.equal(roleOnPage(access, [null, "roadmap"]), "viewer");
  assert.equal(roleOnPage(access, ["welcome"]), "editor");
});

test("owners keep full access whatever the page rules say", () => {
  const access = {
    role: "owner" as const,
    pages: [{ pageId: "roadmap", role: "viewer" as const }],
  };
  assert.equal(roleOnPage(access, ["roadmap"]), "owner");
});

test("a guest reaches only the pages under its rule", () => {
  const guest = {
    role: null,
    pages: [{ pageId: "roadmap", role: "viewer" as const }],
  };
  assert.equal(roleOnPage(guest, ["q1", "roadmap"]), "viewer");
  assert.equal(roleOnPage(guest, ["welcome"]), null);
});

test("roles compare as viewer, commenter, editor, owner", () => {
  assert.equal(canEditAs("editor"), true);
  assert.equal(canEditAs("commenter"), false);
  assert.equal(canEditAs(null), false);
  assert.equal(canCommentAs("commenter"), true);
  assert.equal(canCommentAs("viewer"), false);
  assert.equal(lowerRole("editor", "viewer"), "viewer");
  assert.equal(lowerRole("viewer", "owner"), "viewer");
  assert.equal(lowerRole("editor", null), null);
});
