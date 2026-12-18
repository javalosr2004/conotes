import type { IncomingMessage } from "node:http";
import type { Access } from "@conotes/core";
import type { ServerMessage, Session } from "@conotes/protocol";
import type { ClientAddressSource, RateLimit } from "../accounts/rateLimit";
import { readCookie, sameOrigin } from "../http/apiMessages";
import type {
  Connection,
  SocketPerson,
  WorkspaceSummary,
} from "../socket/acceptSockets";
import { accessEnded } from "../socket/acceptSockets";
import { hashToken } from "../store/database";
import type { Store } from "../store/store";
import type { UserRecord } from "../store/accounts";
import type { WorkspaceRecord } from "../store/workspaces";
import type { WorkspaceHost } from "../workspace/workspaceHost";
import type { Moves } from "./moves";
import type { Pairings } from "./pairings";
import type { RuntimeLinks } from "./runtimeSockets";

export const sessionCookie = "conotes_session";

export interface Team {
  store: Store;
  secret: Buffer;
  dataFolder: string;
  open: (workspaceId: string) => Promise<WorkspaceHost>;
  makeWorkspace: (name: string, ownerId: string) => Promise<WorkspaceRecord>;
  ownerSetUp: (owner: UserRecord) => Promise<void>;
  connections: () => ReadonlySet<Connection>;
  limits: {
    signIn: RateLimit;
    setup: RateLimit;
    accept: RateLimit;
    pairing: RateLimit;
    hooks: RateLimit;
  };
  clientAddresses: ClientAddressSource;
  pairings: Pairings;
  moves: Moves;
  runtimeLinks: RuntimeLinks;
}

export interface Visitor {
  person: SocketPerson;
  session: Session;
}

const noAccess: Access = { role: null, pages: [] };

export function guestLinkId(userId: string): string | null {
  const [kind, linkId] = userId.split(":");
  return kind === "guest" && linkId !== undefined ? linkId : null;
}

export function visitorOf(
  team: Team,
  request: IncomingMessage,
): Visitor | null {
  const token = readCookie(request, sessionCookie);
  if (token === null || token === "" || !sameOrigin(request)) return null;
  const found = team.store.accounts.session(token);
  if (found === null) return null;
  const session = hashToken(token);
  if (found.kind === "user") {
    return {
      person: { userId: found.user.id, name: found.user.name, session },
      session: { kind: "user", user: found.user },
    };
  }
  return {
    person: {
      userId: `guest:${found.link.id}:${session.slice(0, 16)}`,
      name: found.name,
      session,
    },
    session: {
      kind: "guest",
      name: found.name,
      workspaceId: found.link.workspaceId,
      pageId: found.link.pageId,
      role: found.link.role,
    },
  };
}

export function accessOf(
  store: Store,
  workspaceId: string,
  userId: string,
): Access {
  const linkId = guestLinkId(userId);
  if (linkId !== null) {
    const link = store.sharing.link(linkId);
    return link?.workspaceId === workspaceId
      ? { role: null, pages: [{ pageId: link.pageId, role: link.role }] }
      : noAccess;
  }
  const role = store.workspaces.role(workspaceId, userId);
  if (role === null) return noAccess;
  const pages = store.workspaces
    .grants(workspaceId)
    .filter((grant) => grant.userId === userId)
    .map(({ pageId, role: pageRole }) => ({ pageId, role: pageRole }));
  return { role, pages };
}

export function workspacesOf(
  store: Store,
  person: SocketPerson,
): WorkspaceSummary[] {
  const linkId = guestLinkId(person.userId);
  if (linkId === null) {
    return store.workspaces
      .of(person.userId)
      .map(({ id, name, private: own }) => ({
        id,
        name,
        private: own,
        filesRoot: `/files/${id}/`,
      }));
  }
  const link = store.sharing.link(linkId);
  const workspace =
    link === null ? null : store.workspaces.get(link.workspaceId);
  return workspace === null
    ? []
    : [
        {
          id: workspace.id,
          name: workspace.name,
          private: false,
          filesRoot: `/files/${workspace.id}/`,
        },
      ];
}

export function tellPerson(team: Team, userId: string): void {
  const workspaces = (person: SocketPerson): ServerMessage => ({
    v: 1,
    type: "workspaces.listed",
    workspaces: workspacesOf(team.store, person),
  });
  for (const connection of team.connections()) {
    if (connection.person.userId === userId) {
      connection.send(workspaces(connection.person));
    }
  }
}

export function endConnections(
  team: Team,
  ending: (connection: Connection) => boolean,
): void {
  for (const connection of [...team.connections()]) {
    if (ending(connection)) {
      connection.close(accessEnded, "Your access ended");
    }
  }
}
