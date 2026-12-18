import type { ServerMessage } from "@conotes/protocol";
import { linkToken } from "../accounts/linkSecret";
import type { MemberChange } from "../store/workspaces";
import { RequestError } from "../workspace/requestError";
import type { AccessRequest, Listener } from "../workspace/workspaceHost";
import { forgetRuntimes } from "./runtimeRequests";
import { endConnections, tellPerson } from "./team";
import type { Team } from "./team";

export function accessList(team: Team, workspaceId: string): ServerMessage {
  const { store } = team;
  return {
    v: 1,
    type: "access.changed",
    members: store.workspaces.members(workspaceId),
    others: store.workspaces.nonMembers(workspaceId),
    invitations: store.sharing
      .invitations(workspaceId)
      .map(({ id, email, role, expiresAt }) => ({
        id,
        email,
        role,
        expiresAt: new Date(expiresAt).toISOString(),
      })),
    links: store.sharing.links(workspaceId).map(({ id, pageId, role }) => ({
      id,
      pageId,
      role,
      token: linkToken(team.secret, id),
    })),
    grants: store.workspaces.grants(workspaceId),
  };
}

export function tellOwners(team: Team, workspaceId: string): void {
  const message = accessList(team, workspaceId);
  for (const connection of team.connections()) {
    if (
      connection.workspaceId() === workspaceId &&
      team.store.workspaces.role(workspaceId, connection.person.userId) ===
        "owner"
    ) {
      connection.send(message);
    }
  }
}

function memberChanged(change: MemberChange): void {
  if (change === "not-member") {
    throw new RequestError("not-found", "No such member");
  }
  if (change === "last-owner") {
    throw new RequestError("forbidden", "A workspace needs an owner");
  }
}

export async function answerAccessRequest(
  team: Team,
  workspaceId: string,
  listener: Listener,
  message: AccessRequest,
): Promise<void> {
  const { store } = team;
  const host = await team.open(workspaceId);
  switch (message.type) {
    case "access.list":
      listener.send(accessList(team, workspaceId));
      return;
    case "member.add": {
      const added = store.workspaces.addMember(
        workspaceId,
        message.userId,
        message.role,
      );
      if (added === "no-user") {
        throw new RequestError("not-found", "No such person on this server");
      }
      if (added === "private-workspace") {
        throw new RequestError(
          "forbidden",
          "Add people to a teamspace, not a private workspace",
        );
      }
      await host.accessChanged(message.userId);
      tellPerson(team, message.userId);
      break;
    }
    case "member.setRole":
      memberChanged(
        store.workspaces.setRole(workspaceId, message.userId, message.role),
      );
      await host.accessChanged(message.userId);
      break;
    case "member.remove": {
      const computers = store.runtimes
        .inWorkspace(workspaceId)
        .filter((runtime) => runtime.ownerId === message.userId)
        .map((runtime) => runtime.id);
      memberChanged(store.workspaces.removeMember(workspaceId, message.userId));
      await forgetRuntimes(team, workspaceId, computers);
      await host.accessChanged(message.userId);
      endConnections(
        team,
        (connection) =>
          connection.person.userId === message.userId &&
          connection.workspaceId() === workspaceId,
      );
      tellPerson(team, message.userId);
      break;
    }
    case "invitation.create": {
      const invitation = store.sharing.invite({
        workspaceId,
        role: message.role,
        email: message.email,
        invitedBy: listener.userId,
      });
      if (invitation === "private-workspace") {
        throw new RequestError(
          "forbidden",
          "Invite people to a teamspace, not a private workspace",
        );
      }
      listener.send({
        v: 1,
        type: "invitation.created",
        invitationId: invitation.id,
        token: invitation.token,
      });
      break;
    }
    case "invitation.revoke":
      if (!store.sharing.revokeInvitation(workspaceId, message.invitationId)) {
        throw new RequestError("not-found", "No such invitation");
      }
      break;
    case "link.create": {
      await host.persistPageId(message.pageId);
      const link = store.sharing.createLink({
        workspaceId,
        pageId: message.pageId,
        role: message.role,
        createdBy: listener.userId,
      });
      listener.send({
        v: 1,
        type: "link.created",
        linkId: link.id,
        token: linkToken(team.secret, link.id),
      });
      break;
    }
    case "link.revoke":
      if (!store.sharing.revokeLink(workspaceId, message.linkId)) {
        throw new RequestError("not-found", "No such link");
      }
      endConnections(team, (connection) =>
        connection.person.userId.startsWith(`guest:${message.linkId}:`),
      );
      break;
    case "grant.set":
      if (store.workspaces.role(workspaceId, message.userId) === null) {
        throw new RequestError("not-found", "No such member");
      }
      if (message.role !== null) await host.persistPageId(message.pageId);
      store.workspaces.setGrant(
        workspaceId,
        message.pageId,
        message.userId,
        message.role,
      );
      await host.accessChanged(message.userId);
      break;
  }
  tellOwners(team, workspaceId);
}
