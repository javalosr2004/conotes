import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  freeWorkspaceName,
  pageRoleSchema,
  roleSchema,
  type PageRole,
  type Role,
} from "@conotes/protocol";
import { inTransaction, textOf, textOrNull, type Row } from "./database";

export interface WorkspaceRecord {
  id: string;
  name: string;
  private: boolean;
}

export interface MemberRecord {
  userId: string;
  name: string;
  email: string;
  role: Role;
}

export interface GrantRecord {
  pageId: string;
  userId: string;
  role: PageRole;
}

export type MemberChange = "done" | "not-member" | "last-owner";

function workspaceFrom(row: Row): WorkspaceRecord {
  return {
    id: textOf(row, "id"),
    name: textOf(row, "name"),
    private: textOrNull(row, "private_to") !== null,
  };
}

export class WorkspaceNameTaken extends Error {
  constructor(taken: string) {
    super(
      `There is already a teamspace called “${taken}” here. Choose another name.`,
    );
  }
}

export class Workspaces {
  constructor(
    private readonly db: DatabaseSync,
    private readonly now: () => number,
  ) {}

  create(
    name: string,
    ownerId: string,
    id: string = randomUUID(),
  ): WorkspaceRecord {
    return inTransaction(this.db, () => {
      const taken = this.db
        .prepare("SELECT name FROM workspaces WHERE private_to IS NULL")
        .all()
        .map((row) => textOf(row, "name"));
      if (freeWorkspaceName(name, ["Private", ...taken]) !== name.trim()) {
        throw new WorkspaceNameTaken(name.trim());
      }
      const workspace = { id, name, private: false };
      this.db
        .prepare(
          "INSERT INTO workspaces (id, name, private_to, created_at) VALUES (?, ?, NULL, ?)",
        )
        .run(workspace.id, name, this.now());
      this.db
        .prepare(
          "INSERT INTO members (workspace_id, user_id, role) VALUES (?, ?, 'owner')",
        )
        .run(workspace.id, ownerId);
      return workspace;
    });
  }

  get(id: string): WorkspaceRecord | null {
    const row = this.db
      .prepare("SELECT id, name, private_to FROM workspaces WHERE id = ?")
      .get(id);
    return row === undefined ? null : workspaceFrom(row);
  }

  remove(id: string): void {
    this.db.prepare("DELETE FROM workspaces WHERE id = ?").run(id);
  }

  folderMade(id: string): boolean {
    return (
      this.db
        .prepare("SELECT 1 FROM workspaces WHERE id = ? AND folder_made = 1")
        .get(id) !== undefined
    );
  }

  markFolderMade(id: string): void {
    this.db
      .prepare("UPDATE workspaces SET folder_made = 1 WHERE id = ?")
      .run(id);
  }

  all(): WorkspaceRecord[] {
    return this.db
      .prepare(
        "SELECT id, name, private_to FROM workspaces ORDER BY created_at",
      )
      .all()
      .map(workspaceFrom);
  }

  of(userId: string): (WorkspaceRecord & { role: Role })[] {
    return this.db
      .prepare(
        `SELECT w.id, w.name, w.private_to, m.role FROM workspaces w
         JOIN members m ON m.workspace_id = w.id
         WHERE m.user_id = ? ORDER BY w.private_to IS NULL, w.created_at`,
      )
      .all(userId)
      .map((row) => ({
        ...workspaceFrom(row),
        role: roleSchema.parse(textOf(row, "role")),
      }));
  }

  role(workspaceId: string, userId: string): Role | null {
    const row = this.db
      .prepare(
        "SELECT role FROM members WHERE workspace_id = ? AND user_id = ?",
      )
      .get(workspaceId, userId);
    return row === undefined ? null : roleSchema.parse(textOf(row, "role"));
  }

  members(workspaceId: string): MemberRecord[] {
    return this.db
      .prepare(
        `SELECT u.id, u.name, u.email, m.role FROM members m
         JOIN users u ON u.id = m.user_id
         WHERE m.workspace_id = ? ORDER BY u.name, u.email`,
      )
      .all(workspaceId)
      .map((row) => ({
        userId: textOf(row, "id"),
        name: textOf(row, "name"),
        email: textOf(row, "email"),
        role: roleSchema.parse(textOf(row, "role")),
      }));
  }

  nonMembers(workspaceId: string): Omit<MemberRecord, "role">[] {
    return this.db
      .prepare(
        `SELECT u.id, u.name, u.email FROM users u
         JOIN workspaces w ON w.id = ? AND w.private_to IS NULL
         WHERE NOT EXISTS (
           SELECT 1 FROM members m WHERE m.workspace_id = w.id AND m.user_id = u.id
         ) ORDER BY u.name, u.email`,
      )
      .all(workspaceId)
      .map((row) => ({
        userId: textOf(row, "id"),
        name: textOf(row, "name"),
        email: textOf(row, "email"),
      }));
  }

  addMember(
    workspaceId: string,
    userId: string,
    role: Role,
  ): "done" | "no-user" | "private-workspace" {
    return inTransaction(this.db, () => {
      if (this.get(workspaceId)?.private !== false) return "private-workspace";
      const user = this.db
        .prepare("SELECT 1 FROM users WHERE id = ?")
        .get(userId);
      if (user === undefined) return "no-user";
      this.db
        .prepare(
          `INSERT INTO members (workspace_id, user_id, role) VALUES (?, ?, ?)
           ON CONFLICT (workspace_id, user_id) DO NOTHING`,
        )
        .run(workspaceId, userId, role);
      return "done";
    });
  }

  setRole(workspaceId: string, userId: string, role: Role): MemberChange {
    return this.changeMember(workspaceId, userId, role, () => {
      this.db
        .prepare(
          "UPDATE members SET role = ? WHERE workspace_id = ? AND user_id = ?",
        )
        .run(role, workspaceId, userId);
    });
  }

  removeMember(workspaceId: string, userId: string): MemberChange {
    return this.changeMember(workspaceId, userId, null, () => {
      this.db
        .prepare("DELETE FROM members WHERE workspace_id = ? AND user_id = ?")
        .run(workspaceId, userId);
    });
  }

  grants(workspaceId: string): GrantRecord[] {
    return this.db
      .prepare(
        "SELECT page_id, user_id, role FROM grants WHERE workspace_id = ? ORDER BY page_id, user_id",
      )
      .all(workspaceId)
      .map((row) => ({
        pageId: textOf(row, "page_id"),
        userId: textOf(row, "user_id"),
        role: pageRoleSchema.parse(textOf(row, "role")),
      }));
  }

  setGrant(
    workspaceId: string,
    pageId: string,
    userId: string,
    role: PageRole | null,
  ): void {
    if (role === null) {
      this.db
        .prepare(
          "DELETE FROM grants WHERE workspace_id = ? AND page_id = ? AND user_id = ?",
        )
        .run(workspaceId, pageId, userId);
      return;
    }
    this.db
      .prepare(
        `INSERT INTO grants (workspace_id, page_id, user_id, role) VALUES (?, ?, ?, ?)
         ON CONFLICT (workspace_id, page_id, user_id) DO UPDATE SET role = excluded.role`,
      )
      .run(workspaceId, pageId, userId, role);
  }

  private changeMember(
    workspaceId: string,
    userId: string,
    role: Role | null,
    change: () => void,
  ): MemberChange {
    return inTransaction(this.db, () => {
      const current = this.role(workspaceId, userId);
      if (current === null) return "not-member";
      if (current === "owner" && role !== "owner") {
        const owners = this.db
          .prepare(
            "SELECT count(*) AS owners FROM members WHERE workspace_id = ? AND role = 'owner'",
          )
          .get(workspaceId);
        if (owners?.owners === 1) return "last-owner";
      }
      change();
      return "done";
    });
  }
}
