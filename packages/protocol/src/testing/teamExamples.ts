import { ids, sealed, secrets } from "./examples";

const agent = { v: 1, runtimeId: "mac", agent: "claude-code" };

export const teamClientMessages = [
  { v: 1, type: "access.list" },
  { v: 1, type: "member.setRole", userId: "ben", role: "commenter" },
  { v: 1, type: "member.remove", userId: "ben" },
  {
    v: 1,
    type: "invitation.create",
    role: "editor",
    email: "ben@example.com",
  },
  { v: 1, type: "invitation.create", role: "viewer", email: null },
  { v: 1, type: "invitation.revoke", invitationId: ids.invitation },
  { v: 1, type: "link.create", pageId: ids.page, role: "viewer" },
  { v: 1, type: "link.revoke", linkId: ids.link },
  {
    v: 1,
    type: "grant.set",
    pageId: ids.page,
    userId: "ben",
    role: "editor",
  },
  { v: 1, type: "grant.set", pageId: ids.page, userId: "ben", role: null },
  { v: 1, type: "runtime.share", runtimeId: "mac", shared: true },
  { v: 1, type: "runtime.forget", runtimeId: "mac" },
  { ...agent, type: "agent.signIn", methodId: "claude-login" },
  { ...agent, type: "agent.signInSecret", sealed },
];

export const teamServerMessages = [
  {
    v: 1,
    type: "access.changed",
    members: [
      { userId: "ana", name: "Ana", email: "ana@example.com", role: "owner" },
      { userId: "ben", name: "Ben", email: "ben@example.com", role: "viewer" },
    ],
    invitations: [
      { id: ids.invitation, email: null, role: "editor", expiresAt: ids.at },
    ],
    links: [
      {
        id: ids.link,
        pageId: ids.page,
        role: "commenter",
        token: secrets.token,
      },
    ],
    grants: [{ pageId: ids.page, userId: "ben", role: "editor" }],
  },
  {
    v: 1,
    type: "access.changed",
    members: [],
    invitations: [],
    links: [],
    grants: [],
  },
  {
    v: 1,
    type: "invitation.created",
    invitationId: ids.invitation,
    token: secrets.token,
  },
  { v: 1, type: "link.created", linkId: ids.link, token: secrets.token },
  { v: 1, type: "myAccess.changed", role: "viewer", pages: [] },
  {
    v: 1,
    type: "myAccess.changed",
    role: null,
    pages: [{ pageId: ids.page, role: "commenter" }],
  },
  {
    ...agent,
    type: "agent.signInStep",
    publicKey: secrets.publicKey,
    step: {
      kind: "enter",
      url: "https://claude.ai/oauth/authorize?code=true",
      prompt: "Paste the code you get after signing in",
    },
  },
  {
    ...agent,
    type: "agent.signInStep",
    publicKey: secrets.publicKey,
    step: { kind: "done" },
  },
];
