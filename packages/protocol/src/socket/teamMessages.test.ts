import { clientMessageSchema } from "./clientMessage";
import { serverMessageSchema } from "./serverMessage";
import { ids, sealed, secrets, testExamples } from "../testing/examples";
import {
  teamClientMessages,
  teamServerMessages,
} from "../testing/teamExamples";

const agent = { v: 1, runtimeId: "mac", agent: "claude-code" };

testExamples("members, links and sign-in client message", clientMessageSchema, {
  accepts: teamClientMessages,
  rejects: [
    { v: 1, type: "member.setRole", userId: "ben", role: "admin" },
    { v: 1, type: "member.setRole", userId: "", role: "viewer" },
    { v: 1, type: "invitation.create", role: "editor" },
    { v: 1, type: "invitation.create", role: "editor", email: "ben" },
    { v: 1, type: "invitation.revoke", invitationId: secrets.token },
    { v: 1, type: "link.create", pageId: ids.page, role: "owner" },
    { v: 1, type: "link.create", pageId: "Roadmap.md", role: "viewer" },
    { v: 1, type: "grant.set", pageId: ids.page, userId: "ben" },
    {
      v: 1,
      type: "grant.set",
      pageId: ids.page,
      userId: "ben",
      role: "owner",
    },
    { v: 1, type: "runtime.share", runtimeId: "mac" },
    { ...agent, type: "agent.signIn" },
    {
      ...agent,
      type: "agent.signInSecret",
      sealed: { ...sealed, data: "not base64!" },
    },
    { ...agent, type: "agent.signInSecret", secret: "sk-ant-plain" },
    {
      ...agent,
      type: "agent.signInSecret",
      sealed: { ...sealed, iv: "AAAA" },
    },
  ],
});

testExamples("members, links and sign-in server message", serverMessageSchema, {
  accepts: teamServerMessages,
  rejects: [
    {
      v: 1,
      type: "access.changed",
      members: [{ userId: "ana", name: "Ana", role: "owner" }],
      invitations: [],
      links: [],
      grants: [],
    },
    {
      v: 1,
      type: "access.changed",
      members: [],
      invitations: [],
      links: [
        { id: ids.link, pageId: ids.page, role: "owner", token: secrets.token },
      ],
      grants: [],
    },
    {
      v: 1,
      type: "access.changed",
      members: [],
      invitations: [
        { id: ids.invitation, email: null, role: "editor", token: "x" },
      ],
      links: [],
      grants: [],
    },
    {
      v: 1,
      type: "access.changed",
      members: [],
      invitations: [],
      links: [{ id: ids.link, pageId: ids.page, role: "viewer" }],
      grants: [],
    },
    { v: 1, type: "invitation.created", invitationId: ids.invitation },
    { v: 1, type: "link.created", linkId: ids.link, token: "short" },
    { v: 1, type: "myAccess.changed", role: "guest", pages: [] },
    {
      ...agent,
      type: "agent.signInStep",
      step: { kind: "done" },
    },
    {
      ...agent,
      type: "agent.signInStep",
      publicKey: secrets.publicKey,
      step: { kind: "open", url: "javascript:alert(1)", prompt: "Open" },
    },
    {
      ...agent,
      type: "agent.signInStep",
      publicKey: secrets.publicKey,
      step: { kind: "enter", prompt: "Paste the code" },
    },
  ],
});
