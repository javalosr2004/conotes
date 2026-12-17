import {
  acceptInvitationRequestSchema,
  apiErrorSchema,
  createWorkspaceRequestSchema,
  invitationPreviewSchema,
  joinLinkRequestSchema,
  linkPreviewSchema,
  linkTokenSchema,
  sessionSchema,
  setupRequestSchema,
  signInRequestSchema,
  tokenRequestSchema,
  workspaceRefSchema,
} from "./accountRequests";
import { ids, secrets, testExamples } from "../testing/examples";

const account = {
  name: "Ana",
  email: "ana@example.com",
  password: "correct horse battery",
};

testExamples("setup request", setupRequestSchema, {
  accepts: [{ ...account, code: "k3J9-x2Qp-77aa-Zz01" }],
  rejects: [
    account,
    { ...account, code: "   " },
    { ...account, code: "abc", password: "short" },
    { ...account, code: "abc", email: "ana" },
    { ...account, code: "abc", name: " " },
    { ...account, code: "abc", role: "owner" },
  ],
});

testExamples("sign-in request", signInRequestSchema, {
  accepts: [
    { email: "ana@example.com", password: "x" },
    { email: "Ana@Example.com", password: "correct horse battery" },
  ],
  rejects: [
    { email: "ana@example.com" },
    { email: "ana@example.com", password: "" },
    { email: "not-an-email", password: "x" },
    { email: "ana@example.com", password: "x", remember: true },
  ],
});

testExamples("session", sessionSchema, {
  accepts: [
    { kind: "local", command: "conotes" },
    { kind: "local", command: "npx conotes" },
    { kind: "signed-out", setupNeeded: true },
    {
      kind: "user",
      user: { id: "u1", name: "Ana", email: "ana@example.com" },
    },
    {
      kind: "guest",
      name: "Visitor",
      workspaceId: ids.workspace,
      pageId: ids.page,
      role: "viewer",
    },
  ],
  rejects: [
    { kind: "local" },
    { kind: "local", command: "pnpm dlx conotes" },
    { kind: "signed-out" },
    { kind: "user", user: { id: "u1", name: "Ana" } },
    {
      kind: "guest",
      name: "Visitor",
      workspaceId: ids.workspace,
      pageId: ids.page,
      role: "owner",
    },
    { kind: "admin" },
  ],
});

testExamples("invitation preview", invitationPreviewSchema, {
  accepts: [{ workspaceName: "Team notes", role: "editor", invitedBy: "Ana" }],
  rejects: [
    { workspaceName: "Team notes", role: "guest", invitedBy: "Ana" },
    { workspaceName: "", role: "editor", invitedBy: "Ana" },
  ],
});

testExamples("accept invitation request", acceptInvitationRequestSchema, {
  accepts: [
    { token: secrets.token, account: null },
    { token: secrets.token, account },
  ],
  rejects: [
    { token: secrets.token },
    { token: "short", account: null },
    { token: secrets.token, account: { ...account, password: "1234567" } },
  ],
});

testExamples("link preview", linkPreviewSchema, {
  accepts: [
    { pageTitle: "Roadmap", role: "commenter" },
    { pageTitle: "", role: "viewer" },
  ],
  rejects: [{ pageTitle: "Roadmap", role: "owner" }, { role: "viewer" }],
});

testExamples("join link request", joinLinkRequestSchema, {
  accepts: [{ linkId: ids.link, token: secrets.token, name: "Visitor" }],
  rejects: [
    { linkId: ids.link, token: secrets.token, name: "   " },
    { linkId: ids.link, token: secrets.token },
    { token: secrets.token, name: "Visitor" },
    { linkId: "Roadmap", token: secrets.token, name: "Visitor" },
    { linkId: ids.link, token: `${secrets.token}=`, name: "Visitor" },
  ],
});

testExamples("link token", linkTokenSchema, {
  accepts: [{ linkId: ids.link, token: secrets.token }],
  rejects: [{ token: secrets.token }, { linkId: ids.link, token: "short" }],
});

testExamples("token request", tokenRequestSchema, {
  accepts: [{ token: secrets.token }],
  rejects: [{}, { token: "short" }, { token: secrets.token, extra: 1 }],
});

testExamples("create workspace request", createWorkspaceRequestSchema, {
  accepts: [{ name: "Team notes" }],
  rejects: [{ name: "" }, { name: "Team", private: true }, {}],
});

testExamples("API error", apiErrorSchema, {
  accepts: [
    { code: "wrong-password", message: "That email and password do not match" },
    { code: "rate-limited", message: "Try again in a minute" },
  ],
  rejects: [
    { code: "teapot", message: "x" },
    { code: "forbidden", message: "" },
  ],
});

testExamples("workspace reference", workspaceRefSchema, {
  accepts: [{ workspaceId: ids.workspace }],
  rejects: [{}, { workspaceId: "Team notes" }],
});
