import assert from "node:assert/strict";
import { test } from "node:test";
import { ana, ben, openTempStore } from "../testing/tempStore";
import { sessionLifetime, type UserRecord } from "./accounts";

const pageId = "0f8e1d2c-3b4a-4c5d-8e6f-7a8b9c0d1e2f";

function signedUp(user: UserRecord | string): UserRecord {
  assert.ok(typeof user !== "string");
  return user;
}

test("the setup code creates the first owner once", async () => {
  const { store } = await openTempStore();
  assert.equal(store.accounts.needsSetup(), true);
  assert.equal(store.accounts.completeSetup("guess", ana), "wrong-code");
  store.accounts.setSetupCode("old-code");
  store.accounts.setSetupCode("new-code");
  assert.equal(store.accounts.completeSetup("old-code", ana), "wrong-code");
  const owner = signedUp(store.accounts.completeSetup("new-code", ana));
  assert.deepEqual(owner, {
    id: owner.id,
    name: "Ana",
    email: "ana@example.com",
  });
  assert.equal(store.accounts.needsSetup(), false);
  assert.equal(store.accounts.completeSetup("new-code", ben), "wrong-code");
  store.accounts.setSetupCode("later-code");
  assert.equal(store.accounts.completeSetup("later-code", ben), "wrong-code");
});

test("every account gets a private workspace it owns", async () => {
  const { store } = await openTempStore();
  store.accounts.setSetupCode("code");
  const owner = signedUp(store.accounts.completeSetup("code", ana));
  const [own] = store.workspaces.of(owner.id);
  assert.ok(own);
  assert.equal(own.private, true);
  assert.equal(own.role, "owner");
  assert.equal(store.workspaces.removeMember(own.id, owner.id), "last-owner");
});

test("sign-in finds the account by email in any case", async () => {
  const { store } = await openTempStore();
  store.accounts.setSetupCode("code");
  const owner = signedUp(store.accounts.completeSetup("code", ana));
  assert.deepEqual(store.accounts.signInDetails(" ANA@example.COM "), {
    user: owner,
    passwordHash: "scrypt$ana",
  });
  assert.equal(store.accounts.signInDetails("ben@example.com"), null);
  assert.deepEqual(store.accounts.user(owner.id), owner);
});

test("sessions last until they expire or end", async () => {
  const { store, clock } = await openTempStore();
  store.accounts.setSetupCode("code");
  const owner = signedUp(store.accounts.completeSetup("code", ana));
  const token = store.accounts.startSession(owner.id);
  const other = store.accounts.startSession(owner.id);
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(token, other);
  assert.deepEqual(store.accounts.session(token), {
    kind: "user",
    user: owner,
  });
  assert.equal(store.accounts.session(`${token}x`), null);
  store.accounts.endSession(token);
  assert.equal(store.accounts.session(token), null);
  assert.ok(store.accounts.session(other));
  clock.time += sessionLifetime;
  assert.equal(store.accounts.session(other), null);
});

test("a guest session lasts only while its link does", async () => {
  const { store } = await openTempStore();
  store.accounts.setSetupCode("code");
  const owner = signedUp(store.accounts.completeSetup("code", ana));
  const workspace = store.workspaces.create("Team notes", owner.id);
  const link = store.sharing.createLink({
    workspaceId: workspace.id,
    pageId,
    role: "commenter",
    createdBy: owner.id,
  });
  assert.equal(store.accounts.startGuestSession("nope", "Visitor"), null);
  const guest = store.accounts.startGuestSession(link.id, "Visitor");
  assert.ok(guest);
  const expected = {
    id: link.id,
    workspaceId: workspace.id,
    pageId,
    role: "commenter",
  };
  assert.deepEqual(guest.link, expected);
  assert.deepEqual(link, expected);
  assert.deepEqual(store.accounts.session(guest.token), {
    kind: "guest",
    name: "Visitor",
    link: expected,
  });
  assert.equal(store.sharing.revokeLink(workspace.id, link.id), true);
  assert.equal(store.accounts.session(guest.token), null);
  assert.equal(store.sharing.link(link.id), null);
});
