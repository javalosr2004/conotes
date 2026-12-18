import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  hashToken,
  inTransaction,
  newToken,
  numberOf,
  textOf,
  type Row,
} from "./database";

export interface PairedRuntime {
  id: string;
  ownerId: string;
  workspaceId: string;
  name: string;
  publicKey: string;
  shared: boolean;
}

const columns = "id, owner_id, workspace_id, name, public_key, shared";

function runtimeFrom(row: Row): PairedRuntime {
  return {
    id: textOf(row, "id"),
    ownerId: textOf(row, "owner_id"),
    workspaceId: textOf(row, "workspace_id"),
    name: textOf(row, "name"),
    publicKey: textOf(row, "public_key"),
    shared: numberOf(row, "shared") === 1,
  };
}

export class PairedRuntimes {
  constructor(
    private readonly db: DatabaseSync,
    private readonly now: () => number,
  ) {}

  pair(pairing: {
    id?: string;
    ownerId: string;
    workspaceId: string;
    name: string;
    publicKey: string;
  }): { runtime: PairedRuntime; token: string } | "not-member" {
    const member = this.db
      .prepare("SELECT 1 FROM members WHERE workspace_id = ? AND user_id = ?")
      .get(pairing.workspaceId, pairing.ownerId);
    if (member === undefined) return "not-member";
    const runtime = { id: randomUUID(), ...pairing, shared: false };
    const token = newToken();
    this.db
      .prepare(
        `INSERT INTO runtimes (id, token_hash, owner_id, workspace_id, name, public_key, paired_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        runtime.id,
        hashToken(token),
        runtime.ownerId,
        runtime.workspaceId,
        runtime.name,
        runtime.publicKey,
        this.now(),
      );
    return { runtime, token };
  }

  pairAll(
    workspaceIds: readonly string[],
    computer: { ownerId: string; name: string; publicKey: string },
  ): { runtime: PairedRuntime; token: string }[] | "not-member" {
    return inTransaction(this.db, () => {
      const paired: { runtime: PairedRuntime; token: string }[] = [];
      for (const workspaceId of workspaceIds) {
        const one = this.pair({ workspaceId, ...computer });
        if (one === "not-member") {
          for (const { runtime } of paired) this.forget(runtime.id);
          return one;
        }
        paired.push(one);
      }
      return paired;
    });
  }

  byToken(token: string): PairedRuntime | null {
    const row = this.db
      .prepare(`SELECT ${columns} FROM runtimes WHERE token_hash = ?`)
      .get(hashToken(token));
    return row === undefined ? null : runtimeFrom(row);
  }

  get(id: string): PairedRuntime | null {
    const row = this.db
      .prepare(`SELECT ${columns} FROM runtimes WHERE id = ?`)
      .get(id);
    return row === undefined ? null : runtimeFrom(row);
  }

  inWorkspace(workspaceId: string): PairedRuntime[] {
    return this.db
      .prepare(
        `SELECT ${columns} FROM runtimes WHERE workspace_id = ? ORDER BY paired_at`,
      )
      .all(workspaceId)
      .map(runtimeFrom);
  }

  setShared(id: string, shared: boolean): void {
    this.db
      .prepare("UPDATE runtimes SET shared = ? WHERE id = ?")
      .run(shared ? 1 : 0, id);
  }

  forget(id: string): void {
    this.db.prepare("DELETE FROM runtimes WHERE id = ?").run(id);
  }
}
