import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { pageRoleSchema } from "@conotes/protocol";
import {
  hashToken,
  inTransaction,
  newToken,
  textOf,
  textOrNull,
  type Row,
} from "./database";
import type { LinkRecord } from "./sharing";

export const sessionLifetime = 30 * 24 * 60 * 60 * 1000;

export interface UserRecord {
  id: string;
  name: string;
  email: string;
}

export interface NewAccount {
  name: string;
  email: string;
  passwordHash: string;
}

export type SessionRecord =
  | { kind: "user"; user: UserRecord }
  | { kind: "guest"; name: string; link: LinkRecord };

export function normalEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function userFrom(row: Row): UserRecord {
  return {
    id: textOf(row, "id"),
    name: textOf(row, "name"),
    email: textOf(row, "email"),
  };
}

export function linkFrom(row: Row): LinkRecord {
  return {
    id: textOf(row, "id"),
    workspaceId: textOf(row, "workspace_id"),
    pageId: textOf(row, "page_id"),
    role: pageRoleSchema.parse(textOf(row, "role")),
  };
}

export function insertUser(
  db: DatabaseSync,
  now: number,
  account: NewAccount,
): UserRecord | "email-taken" {
  const email = normalEmail(account.email);
  const taken = db.prepare("SELECT 1 FROM users WHERE email = ?").get(email);
  if (taken !== undefined) return "email-taken";
  const user = { id: randomUUID(), name: account.name, email };
  db.prepare(
    "INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
  ).run(user.id, email, user.name, account.passwordHash, now);
  const workspaceId = randomUUID();
  db.prepare(
    "INSERT INTO workspaces (id, name, private_to, created_at) VALUES (?, 'Private', ?, ?)",
  ).run(workspaceId, user.id, now);
  db.prepare(
    "INSERT INTO members (workspace_id, user_id, role) VALUES (?, ?, 'owner')",
  ).run(workspaceId, user.id);
  return user;
}

export class Accounts {
  constructor(
    private readonly db: DatabaseSync,
    private readonly now: () => number,
  ) {}

  needsSetup(): boolean {
    return this.db.prepare("SELECT 1 FROM users LIMIT 1").get() === undefined;
  }

  setSetupCode(code: string): void {
    if (!this.needsSetup()) return;
    this.db
      .prepare(
        "INSERT INTO setup (only, code_hash) VALUES (1, ?) ON CONFLICT (only) DO UPDATE SET code_hash = excluded.code_hash",
      )
      .run(hashToken(code));
  }

  setupCodeWorks(code: string): boolean {
    return (
      this.needsSetup() &&
      this.db
        .prepare("SELECT 1 FROM setup WHERE code_hash = ?")
        .get(hashToken(code)) !== undefined
    );
  }

  completeSetup(
    code: string,
    account: NewAccount,
  ): UserRecord | "wrong-code" | "email-taken" {
    return inTransaction(this.db, () => {
      const known = this.db
        .prepare("SELECT 1 FROM setup WHERE code_hash = ?")
        .get(hashToken(code));
      if (known === undefined || !this.needsSetup()) return "wrong-code";
      const user = insertUser(this.db, this.now(), account);
      if (user !== "email-taken") this.db.exec("DELETE FROM setup");
      return user;
    });
  }

  user(id: string): UserRecord | null {
    const row = this.db
      .prepare("SELECT id, name, email FROM users WHERE id = ?")
      .get(id);
    return row === undefined ? null : userFrom(row);
  }

  isServerOwner(id: string): boolean {
    const row = this.db
      .prepare("SELECT id FROM users ORDER BY created_at, rowid LIMIT 1")
      .get();
    return row !== undefined && textOf(row, "id") === id;
  }

  signInDetails(
    email: string,
  ): { user: UserRecord; passwordHash: string } | null {
    const row = this.db
      .prepare(
        "SELECT id, name, email, password_hash FROM users WHERE email = ?",
      )
      .get(normalEmail(email));
    if (row === undefined) return null;
    return { user: userFrom(row), passwordHash: textOf(row, "password_hash") };
  }

  startSession(userId: string): string {
    return this.insertSession(userId, null, null);
  }

  startGuestSession(
    linkId: string,
    name: string,
  ): { token: string; link: LinkRecord } | null {
    return inTransaction(this.db, () => {
      const row = this.db
        .prepare(
          "SELECT id, workspace_id, page_id, role FROM links WHERE id = ?",
        )
        .get(linkId);
      if (row === undefined) return null;
      const link = linkFrom(row);
      return { token: this.insertSession(null, link.id, name), link };
    });
  }

  session(token: string): SessionRecord | null {
    const row = this.db
      .prepare(
        "SELECT user_id, link_id, guest_name FROM sessions WHERE token_hash = ? AND expires_at > ?",
      )
      .get(hashToken(token), this.now());
    if (row === undefined) return null;
    const userId = textOrNull(row, "user_id");
    if (userId !== null) {
      const user = this.user(userId);
      return user === null ? null : { kind: "user", user };
    }
    const link = this.db
      .prepare("SELECT id, workspace_id, page_id, role FROM links WHERE id = ?")
      .get(textOf(row, "link_id"));
    if (link === undefined) return null;
    return {
      kind: "guest",
      name: textOf(row, "guest_name"),
      link: linkFrom(link),
    };
  }

  sessionLive(tokenHash: string): boolean {
    return (
      this.db
        .prepare(
          "SELECT 1 FROM sessions WHERE token_hash = ? AND expires_at > ?",
        )
        .get(tokenHash, this.now()) !== undefined
    );
  }

  endSession(token: string): void {
    this.db
      .prepare("DELETE FROM sessions WHERE token_hash = ?")
      .run(hashToken(token));
  }

  private insertSession(
    userId: string | null,
    linkId: string | null,
    guestName: string | null,
  ): string {
    const now = this.now();
    this.db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now);
    const token = newToken();
    this.db
      .prepare(
        "INSERT INTO sessions (token_hash, user_id, link_id, guest_name, expires_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(hashToken(token), userId, linkId, guestName, now + sessionLifetime);
    return token;
  }
}
