import assert from "node:assert/strict";
import { test } from "node:test";
import { ana, ben, openTempStore } from "../testing/tempStore";
import { invitationLifetime } from "./sharing";

const pageId = "0f8e1d2c-3b4a-4c5d-8e6f-7a8b9c0d1e2f";
const publicKey = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE";

async function teamOfOne() {
  const temp = await openTempStore();
  const { store } = temp;
  store.accounts.setSetupCode("code");
  const owner = store.accounts.completeSetup("code", ana);
  assert.ok(typeof owner !== "string");
  const workspace = store.workspaces.create("Team notes", owner.id);
  const invite = (role: "editor" | "viewer" | "owner" = "editor") => {
    const invitation = store.sharing.invite({
      workspaceId: workspace.id,
      role,
      email: null,
      invitedBy: owner.id,
    });
    assert.ok(typeof invitation !== "string");
    return invitation;
  };
  return { ...temp, owner, workspace, invite };
}

test("an invitation makes a new account a member once", async () => {
  const { store, workspace, invite } = await teamOfOne();
  const invitation = invite("editor");
  assert.deepEqual(store.sharing.previewInvitation(invitation.token), {
    workspaceName: "Team notes",
    role: "editor",
    invitedBy: "Ana",
  });
  const joined = store.sharing.accept(invitation.token, ben);
  assert.ok(typeof joined !== "string");
  assert.equal(joined.workspaceId, workspace.id);
  assert.equal(store.workspaces.role(workspace.id, joined.user.id), "editor");
  assert.equal(store.sharing.accept(invitation.token, ben), "invalid");
  assert.equal(store.sharing.previewInvitation(invitation.token), null);
  assert.deepEqual(
    store.workspaces.of(joined.user.id).map((entry) => entry.private),
    [true, false],
  );
});

test("an invitation refuses a taken email and keeps working", async () => {
  const { store, invite } = await teamOfOne();
  const invitation = invite();
  assert.equal(
    store.sharing.accept(invitation.token, {
      ...ben,
      email: "ANA@example.com",
    }),
    "email-taken",
  );
  assert.ok(store.sharing.previewInvitation(invitation.token));
});

test("invitations expire and can be revoked", async () => {
  const { store, clock, workspace, invite } = await teamOfOne();
  const revoked = invite();
  const expiring = invite("viewer");
  assert.deepEqual(
    store.sharing
      .invitations(workspace.id)
      .map((entry) => entry.id)
      .sort(),
    [revoked.id, expiring.id].sort(),
  );
  assert.equal(store.sharing.revokeInvitation(workspace.id, revoked.id), true);
  assert.equal(store.sharing.accept(revoked.token, ben), "invalid");
  clock.time += invitationLifetime;
  assert.deepEqual(store.sharing.invitations(workspace.id), []);
  assert.equal(store.sharing.accept(expiring.token, ben), "invalid");
});

test("accepting never lowers an existing member's role", async () => {
  const { store, owner, workspace, invite } = await teamOfOne();
  const joined = store.sharing.accept(invite("viewer").token, {
    userId: owner.id,
  });
  assert.ok(typeof joined !== "string");
  assert.equal(store.workspaces.role(workspace.id, owner.id), "owner");
});

test("nobody is invited into a private workspace", async () => {
  const { store, owner } = await teamOfOne();
  const [own] = store.workspaces.of(owner.id);
  assert.ok(own?.private);
  assert.equal(
    store.sharing.invite({
      workspaceId: own.id,
      role: "editor",
      email: null,
      invitedBy: owner.id,
    }),
    "private-workspace",
  );
});

test("a workspace always keeps an owner", async () => {
  const { store, owner, workspace, invite } = await teamOfOne();
  const joined = store.sharing.accept(invite("owner").token, ben);
  assert.ok(typeof joined !== "string");
  const second = joined.user.id;
  assert.equal(
    store.workspaces.setRole(workspace.id, owner.id, "viewer"),
    "done",
  );
  assert.equal(
    store.workspaces.setRole(workspace.id, second, "editor"),
    "last-owner",
  );
  assert.equal(
    store.workspaces.removeMember(workspace.id, second),
    "last-owner",
  );
  assert.equal(
    store.workspaces.setRole(workspace.id, "nobody", "editor"),
    "not-member",
  );
  assert.deepEqual(
    store.workspaces.members(workspace.id).map((member) => member.role),
    ["viewer", "owner"],
  );
});

test("page grants are set, changed and removed", async () => {
  const { store, owner, workspace } = await teamOfOne();
  store.workspaces.setGrant(workspace.id, pageId, owner.id, "viewer");
  store.workspaces.setGrant(workspace.id, pageId, owner.id, "commenter");
  assert.deepEqual(store.workspaces.grants(workspace.id), [
    { pageId, userId: owner.id, role: "commenter" },
  ]);
  store.workspaces.setGrant(workspace.id, pageId, owner.id, null);
  assert.deepEqual(store.workspaces.grants(workspace.id), []);
});

test("only members pair runtimes, and leaving forgets them", async () => {
  const { store, workspace, invite } = await teamOfOne();
  const joined = store.sharing.accept(invite("editor").token, ben);
  assert.ok(typeof joined !== "string");
  const pairing = {
    ownerId: joined.user.id,
    workspaceId: workspace.id,
    name: "Ben's laptop",
    publicKey,
    computerHash: null,
  };
  const paired = store.runtimes.pair(pairing);
  assert.ok(typeof paired !== "string");
  assert.deepEqual(store.runtimes.byToken(paired.token), paired.runtime);
  store.runtimes.setShared(paired.runtime.id, true);
  assert.equal(store.runtimes.get(paired.runtime.id)?.shared, true);
  assert.equal(
    store.workspaces.removeMember(workspace.id, joined.user.id),
    "done",
  );
  assert.equal(store.runtimes.byToken(paired.token), null);
  assert.equal(store.runtimes.pair(pairing), "not-member");
});

test("a forgotten runtime's token stops working", async () => {
  const { store, owner, workspace } = await teamOfOne();
  const paired = store.runtimes.pair({
    ownerId: owner.id,
    workspaceId: workspace.id,
    name: "MacBook",
    publicKey,
    computerHash: null,
  });
  assert.ok(typeof paired !== "string");
  assert.deepEqual(store.runtimes.inWorkspace(workspace.id), [paired.runtime]);
  store.runtimes.forget(paired.runtime.id);
  assert.equal(store.runtimes.byToken(paired.token), null);
});

test("favorites are kept per person and workspace", async () => {
  const { store, owner, workspace } = await teamOfOne();
  assert.deepEqual(store.preferences.favorites(owner.id, workspace.id), []);
  store.preferences.setFavorites(owner.id, workspace.id, [pageId]);
  assert.deepEqual(store.preferences.favorites(owner.id, workspace.id), [
    pageId,
  ]);
  assert.throws(() => {
    store.preferences.setFavorites(owner.id, workspace.id, [pageId, pageId]);
  });
});
