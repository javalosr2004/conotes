import type { IncomingMessage, ServerResponse } from "node:http";
import {
  acceptInvitationRequestSchema,
  createWorkspaceRequestSchema,
  joinLinkRequestSchema,
  linkTokenSchema,
  setupRequestSchema,
  signInRequestSchema,
  tokenRequestSchema,
} from "@conotes/protocol";
import type { Session, WorkspaceRef } from "@conotes/protocol";
import { isLinkToken } from "../accounts/linkSecret";
import { hashPassword, passwordMatches } from "../accounts/passwords";
import { clientAddress } from "../accounts/rateLimit";
import {
  ApiRefusal,
  cookieHeader,
  readCookie,
  readJson,
  sameOrigin,
  sendJson,
} from "../http/apiMessages";
import { normalEmail, sessionLifetime } from "../store/accounts";
import type { LinkRecord } from "../store/sharing";
import { tellOwners } from "./accessRequests";
import { answerPairing } from "./pairingRoutes";
import { endConnections, sessionCookie, tellPerson, visitorOf } from "./team";
import type { Team } from "./team";

type Respond = (
  body: Session | WorkspaceRef | object,
  token?: string | null,
) => void;

export async function limited<T>(
  team: Team,
  kind: keyof Team["limits"],
  key: string,
  attempt: () => Promise<T>,
): Promise<T> {
  const limit = team.limits[kind];
  if (!limit.allow(key)) {
    throw new ApiRefusal("rate-limited", "Too many tries. Wait a minute");
  }
  const result = await attempt();
  limit.forgive(key);
  return result;
}

export function addressOf(team: Team, request: IncomingMessage): string {
  return clientAddress(request, team.clientAddresses);
}

export function signedInUser(team: Team, request: IncomingMessage): string {
  const visitor = visitorOf(team, request);
  if (visitor?.session.kind !== "user") {
    throw new ApiRefusal("signed-out", "Sign in first");
  }
  return visitor.person.userId;
}

function linkOf(team: Team, linkId: string, token: string): LinkRecord {
  const link = isLinkToken(team.secret, linkId, token)
    ? team.store.sharing.link(linkId)
    : null;
  if (link === null) {
    throw new ApiRefusal("expired", "This link was turned off");
  }
  return link;
}

async function answer(
  team: Team,
  request: IncomingMessage,
  route: string,
  respond: Respond,
): Promise<void> {
  const { store } = team;
  switch (route) {
    case "GET /api/session":
      respond(
        visitorOf(team, request)?.session ?? {
          kind: "signed-out",
          setupNeeded: store.accounts.needsSetup(),
        },
      );
      return;
    case "POST /api/setup": {
      const body = await readJson(request, setupRequestSchema);
      const user = await limited(
        team,
        "setup",
        addressOf(team, request),
        async () => {
          if (!store.accounts.setupCodeWorks(body.code)) {
            throw new ApiRefusal("forbidden", "That setup code does not work");
          }
          const done = store.accounts.completeSetup(body.code, {
            name: body.name,
            email: body.email,
            passwordHash: await hashPassword(body.password),
          });
          if (done === "wrong-code") {
            throw new ApiRefusal("forbidden", "That setup code does not work");
          }
          return done;
        },
      );
      if (user === "email-taken") {
        throw new ApiRefusal("conflict", "That email already has an account");
      }
      await team.ownerSetUp(user);
      respond({ kind: "user", user }, store.accounts.startSession(user.id));
      return;
    }
    case "POST /api/sign-in": {
      const body = await readJson(request, signInRequestSchema);
      const key = `${normalEmail(body.email)} ${addressOf(team, request)}`;
      const details = await limited(team, "signIn", key, async () => {
        const found = store.accounts.signInDetails(body.email);
        const matches = await passwordMatches(
          body.password,
          found?.passwordHash ?? null,
        );
        if (found === null || !matches) {
          throw new ApiRefusal(
            "wrong-password",
            "That email and password do not match",
          );
        }
        return found;
      });
      respond(
        { kind: "user", user: details.user },
        store.accounts.startSession(details.user.id),
      );
      return;
    }
    case "POST /api/sign-out": {
      if (!sameOrigin(request)) {
        throw new ApiRefusal("forbidden", "Requests must come from this site");
      }
      const visitor = visitorOf(team, request);
      store.accounts.endSession(readCookie(request, sessionCookie) ?? "");
      if (visitor !== null) {
        endConnections(
          team,
          (connection) => connection.person.session === visitor.person.session,
        );
      }
      respond({}, null);
      return;
    }
    case "POST /api/invitations/preview": {
      const { token } = await readJson(request, tokenRequestSchema);
      const preview = store.sharing.previewInvitation(token);
      if (preview === null) {
        throw new ApiRefusal("expired", "This invitation was used or expired");
      }
      respond(preview);
      return;
    }
    case "POST /api/invitations/accept": {
      const body = await readJson(request, acceptInvitationRequestSchema);
      const { account } = body;
      const accepted = await limited(
        team,
        "accept",
        addressOf(team, request),
        async () => {
          if (store.sharing.previewInvitation(body.token) === null) {
            throw new ApiRefusal(
              "expired",
              "This invitation was used or expired",
            );
          }
          return store.sharing.accept(
            body.token,
            account === null
              ? { userId: signedInUser(team, request) }
              : {
                  name: account.name,
                  email: account.email,
                  passwordHash: await hashPassword(account.password),
                },
          );
        },
      );
      if (accepted === "invalid") {
        throw new ApiRefusal("expired", "This invitation was used or expired");
      }
      if (accepted === "wrong-email") {
        throw new ApiRefusal(
          "forbidden",
          "This invitation was sent to a different email",
        );
      }
      if (accepted === "email-taken") {
        throw new ApiRefusal(
          "conflict",
          "That email already has an account. Sign in, then open the invitation again",
        );
      }
      tellPerson(team, accepted.user.id);
      tellOwners(team, accepted.workspaceId);
      respond(
        { workspaceId: accepted.workspaceId },
        body.account === null
          ? undefined
          : store.accounts.startSession(accepted.user.id),
      );
      return;
    }
    case "POST /api/links/preview": {
      const body = await readJson(request, linkTokenSchema);
      const link = linkOf(team, body.linkId, body.token);
      const host = await team.open(link.workspaceId);
      const entry = host
        .entries()
        .find((item) => item.entry.id === link.pageId)?.entry;
      respond({ pageTitle: entry?.title ?? "", role: link.role });
      return;
    }
    case "POST /api/links/join": {
      const body = await readJson(request, joinLinkRequestSchema);
      const link = linkOf(team, body.linkId, body.token);
      const guest = store.accounts.startGuestSession(link.id, body.name);
      if (guest === null) {
        throw new ApiRefusal("expired", "This link was turned off");
      }
      respond(
        {
          kind: "guest",
          name: body.name,
          workspaceId: link.workspaceId,
          pageId: link.pageId,
          role: link.role,
        },
        guest.token,
      );
      return;
    }
    case "POST /api/workspaces": {
      const userId = signedInUser(team, request);
      const body = await readJson(request, createWorkspaceRequestSchema);
      const workspace = await team.makeWorkspace(body.name, userId);
      tellPerson(team, userId);
      respond({ workspaceId: workspace.id });
      return;
    }
    default: {
      const answered = await answerPairing(team, request, route);
      if (answered === null) {
        throw new ApiRefusal("not-found", "No such request");
      }
      respond(answered);
    }
  }
}

export async function answerAccountRequest(
  team: Team,
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
): Promise<void> {
  await answer(
    team,
    request,
    `${request.method ?? "GET"} ${pathname}`,
    (body, token) => {
      const headers: Record<string, string> =
        token === undefined
          ? {}
          : {
              "Set-Cookie": cookieHeader(
                request,
                sessionCookie,
                token,
                sessionLifetime / 1000,
              ),
            };
      sendJson(response, body, headers);
    },
  );
}
