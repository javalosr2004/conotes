import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseWorkspace } from "./workspaceChoice";

const own = { id: "a", name: "Private", private: true, filesRoot: "/files/a/" };
const team = {
  id: "b",
  name: "Team notes",
  private: false,
  filesRoot: "/files/b/",
};
const ana = { id: "u1", name: "Ana", email: "ana@example.com" };

test("a person opens the workspace they asked for, then the last one, then the first", () => {
  const user = { kind: "user" as const, user: ana };
  assert.equal(chooseWorkspace([own, team], user, ["b", "a"])?.id, "b");
  assert.equal(chooseWorkspace([own, team], user, ["gone", "a"])?.id, "a");
  assert.equal(chooseWorkspace([own, team], user, [null, null])?.id, "a");
  assert.equal(chooseWorkspace([], user, ["a"]), null);
});

test("a guest opens only the workspace of its link", () => {
  const guest = {
    kind: "guest" as const,
    name: "Visitor",
    workspaceId: "b",
    pageId: "p",
    role: "viewer" as const,
  };
  assert.equal(chooseWorkspace([team], guest, ["a"])?.id, "b");
});

test("on this computer only the workspace in the address opens, never another one", () => {
  const local = { kind: "local" as const, command: "conotes" as const };
  assert.equal(chooseWorkspace([own, team], local, ["b", "a"])?.id, "b");
  assert.equal(chooseWorkspace([own, team], local, ["gone", "a"]), null);
  assert.equal(chooseWorkspace([own, team], local, [null]), null);
});
