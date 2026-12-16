import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { roleSchema, type PageRole, type Role } from "@conotes/protocol";
import {
  insertUser,
  linkFrom,
  normalEmail,
  userFrom,
  type NewAccount,
  type UserRecord,
} from "./accounts";
import {
  hashToken,
  inTransaction,
  newToken,
  numberOf,
  textOf,
  textOrNull,
} from "./database";

export const invitationLifetime = 7 * 24 * 60 * 60 * 1000;

export interface InvitationRecord {
  id: string;
  workspaceId: string;
  email: string | null;
  role: Role;
  expiresAt: number;
}

export interface InvitationPreview {
  workspaceName: string;
  role: Role;
  invitedBy: string;
}

export interface LinkRecord {
  id: string;
  workspaceId: string;
  pageId: string;
  role: PageRole;
}

export type Joiner = { userId: string } | NewAccount;

export class Sharing {
  constructor(
    private readonly db: DatabaseSync,
    private readonly now: () => number,
  ) {}

  invite(invitation: {
    workspaceId: string;
    role: Role;
    email: string | null;
    invitedBy: string;
  }): { id: string; token: string } | "private-workspace" {
    return inTransaction(this.db, () => {
      const workspace = this.db
        .prepare("SELECT private_to FROM workspaces WHERE id = ?")
        .get(invitation.workspaceId);
      if (workspace !== undefined && workspace.private_to !== null) {
        return "private-workspace";
      }
      const now = this.now();
      this.db.prepare("DELETE FROM invitations WHERE expires_at <= ?").run(now);
      const id = randomUUID();
      const token = newToken();
      this.db
        .prepare(
          `INSERT INTO invitations (id, token_hash, workspace_id, role, email, invited_by, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          hashToken(token),
          invitation.workspaceId,
          invitation.role,
          invitation.email === null ? null : normalEmail(invitation.email),
          invitation.invitedBy,
          now + invitationLifetime,
        );
      return { id, token };
    });
  }

  invitations(workspaceId: string): InvitationRecord[] {
    return this.db
      .prepare(
        `SELECT id, workspace_id, email, role, expires_at FROM invitations
         WHERE workspace_id = ? AND expires_at > ? ORDER BY expires_at`,
      )
      .all(workspaceId, this.now())
      .map((row) => ({
        id: textOf(row, "id"),
        workspaceId: textOf(row, "workspace_id"),
        email: textOrNull(row, "email"),
        role: roleSchema.parse(textOf(row, "role")),
        expiresAt: numberOf(row, "expires_at"),
      }));
  }

  previewInvitation(token: string): InvitationPreview | null {
    const row = this.db
      .prepare(
        `SELECT w.name AS workspace_name, i.role, u.name AS invited_by
         FROM invitations i
         JOIN workspaces w ON w.id = i.workspace_id
         JOIN users u ON u.id = i.invited_by
         WHERE i.token_hash = ? AND i.expires_at > ?`,
      )
      .get(hashToken(token), this.now());
    if (row === undefined) return null;
    return {
      workspaceName: textOf(row, "workspace_name"),
      role: roleSchema.parse(textOf(row, "role")),
      invitedBy: textOf(row, "invited_by"),
    };
  }

  accept(
    token: string,
    joiner: Joiner,
  ):
    | { user: UserRecord; workspaceId: string }
    | "invalid"
    | "email-taken"
    | "wrong-email" {
    return inTransaction(this.db, () => {
      const invitation = this.db
        .prepare(
          "SELECT id, workspace_id, role, email FROM invitations WHERE token_hash = ? AND expires_at > ?",
        )
        .get(hashToken(token), this.now());
      if (invitation === undefined) return "invalid";
      const existing =
        "userId" in joiner ? this.existingUser(joiner.userId) : null;
      const joinerEmail = "userId" in joiner ? existing?.email : joiner.email;
      if (joinerEmail === undefined) return "invalid";
      const email = textOrNull(invitation, "email");
      if (email !== null && normalEmail(joinerEmail) !== email) {
        return "wrong-email";
      }
      const user =
        "userId" in joiner
          ? existing
          : insertUser(this.db, this.now(), joiner);
      if (user === null) return "invalid";
      if (user === "email-taken") return "email-taken";
      const workspaceId = textOf(invitation, "workspace_id");
      this.db
        .prepare(
          `INSERT INTO members (workspace_id, user_id, role) VALUES (?, ?, ?)
           ON CONFLICT (workspace_id, user_id) DO NOTHING`,
        )
        .run(workspaceId, user.id, textOf(invitation, "role"));
      this.db
        .prepare("DELETE FROM invitations WHERE id = ?")
        .run(textOf(invitation, "id"));
      return { user, workspaceId };
    });
  }

  revokeInvitation(workspaceId: string, id: string): boolean {
    const result = this.db
      .prepare("DELETE FROM invitations WHERE workspace_id = ? AND id = ?")
      .run(workspaceId, id);
    return result.changes > 0;
  }

  createLink(link: {
    workspaceId: string;
    pageId: string;
    role: PageRole;
    createdBy: string;
  }): LinkRecord {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO links (id, workspace_id, page_id, role, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        link.workspaceId,
        link.pageId,
        link.role,
        link.createdBy,
        this.now(),
      );
    return {
      id,
      workspaceId: link.workspaceId,
      pageId: link.pageId,
      role: link.role,
    };
  }

  links(workspaceId: string): LinkRecord[] {
    return this.db
      .prepare(
        "SELECT id, workspace_id, page_id, role FROM links WHERE workspace_id = ? ORDER BY created_at",
      )
      .all(workspaceId)
      .map(linkFrom);
  }

  link(id: string): LinkRecord | null {
    const row = this.db
      .prepare("SELECT id, workspace_id, page_id, role FROM links WHERE id = ?")
      .get(id);
    return row === undefined ? null : linkFrom(row);
  }

  revokeLink(workspaceId: string, id: string): boolean {
    const result = this.db
      .prepare("DELETE FROM links WHERE workspace_id = ? AND id = ?")
      .run(workspaceId, id);
    return result.changes > 0;
  }

  private existingUser(userId: string): UserRecord | null {
    const row = this.db
      .prepare("SELECT id, name, email FROM users WHERE id = ?")
      .get(userId);
    return row === undefined ? null : userFrom(row);
  }
}
