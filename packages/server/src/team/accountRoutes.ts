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
import {
  ApiRefusal,
  cookieHeader,
  readCookie,
  readJson,
  sameOrigin,
  sendJson,
} from "../http/apiMessages";
import { sessionLifetime } from "../store/accounts";
import type { LinkRecord } from "../store/sharing";
import { tellOwners } from "./accessRequests";
import { answerPairing } from "./pairingRoutes";
import { endConnections, sessionCookie, tellPerson, visitorOf } from "./team";
import type { Team } from "./team";

type Respond = (
  body: Session | WorkspaceRef | object,
  token?: string | null,
) => void;

export function limited(
  team: Team,
  kind: keyof Team["limits"],
  request: IncomingMessage,
): void {
  if (!team.limits[kind].allow(request.socket.remoteAddress ?? "unknown")) {
    throw new ApiRefusal("rate-limited", "Too many tries. Wait a minute");
  }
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
      limited(team, "setup", request);
      const body = await readJson(request, setupRequestSchema);
      const user = store.accounts.completeSetup(body.code, {
        name: body.name,
        email: body.email,
        passwordHash: await hashPassword(body.password),
      });
      if (user === "wrong-code") {
        throw new ApiRefusal("forbidden", "That setup code does not work");
      }
      if (user === "email-taken") {
        throw new ApiRefusal("conflict", "That email already has an account");
      }
      respond({ kind: "user", user }, store.accounts.startSession(user.id));
      return;
    }
    case "POST /api/sign-in": {
      limited(team, "signIn", request);
      const body = await readJson(request, signInRequestSchema);
      const details = store.accounts.signInDetails(body.email);
      const matches = await passwordMatches(
        body.password,
        details?.passwordHash ?? null,
      );
      if (details === null || !matches) {
        throw new ApiRefusal(
          "wrong-password",
          "That email and password do not match",
        );
      }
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
      const joiner =
        body.account === null
          ? { userId: signedInUser(team, request) }
          : {
              name: body.account.name,
              email: body.account.email,
              passwordHash: await hashPassword(body.account.password),
            };
      const accepted = store.sharing.accept(body.token, joiner);
      if (accepted === "invalid") {
        throw new ApiRefusal("expired", "This invitation was used or expired");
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
      const workspace = store.workspaces.create(body.name, userId);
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
