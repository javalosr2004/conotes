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

export interface Pairing {
  id?: string;
  ownerId: string;
  workspaceId: string;
  name: string;
  publicKey: string;
  computerHash: string | null;
}

interface Paired {
  runtime: PairedRuntime;
  token: string;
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

  pair(pairing: Pairing): Paired | "not-member" {
    return this.isMember(pairing) ? this.keep(pairing) : "not-member";
  }

  pairAll(
    workspaceIds: readonly string[],
    computer: Omit<Pairing, "id" | "workspaceId">,
  ): Paired[] | "not-member" {
    return inTransaction(this.db, () => {
      const pairings = workspaceIds.map((workspaceId) => ({
        workspaceId,
        ...computer,
      }));
      return pairings.every((pairing) => this.isMember(pairing))
        ? pairings.map((pairing) => this.keep(pairing))
        : "not-member";
    });
  }

  sameComputer(
    of: Pick<Pairing, "workspaceId" | "ownerId" | "computerHash">,
  ): { id: string; name: string } | null {
    const row = this.db
      .prepare(
        "SELECT id, name FROM runtimes WHERE workspace_id = ? AND owner_id = ? AND computer_hash = ?",
      )
      .get(of.workspaceId, of.ownerId, of.computerHash);
    return row === undefined
      ? null
      : { id: textOf(row, "id"), name: textOf(row, "name") };
  }

  recognise(id: string, computerHash: string): void {
    this.db
      .prepare("UPDATE OR IGNORE runtimes SET computer_hash = ? WHERE id = ?")
      .run(computerHash, id);
  }

  byToken(token: string): PairedRuntime | null {
    const row = this.db
      .prepare(
        `SELECT ${columns} FROM runtimes WHERE token_hash = ? AND removed = 0`,
      )
      .get(hashToken(token));
    return row === undefined ? null : runtimeFrom(row);
  }

  get(id: string): PairedRuntime | null {
    const row = this.db
      .prepare(`SELECT ${columns} FROM runtimes WHERE id = ? AND removed = 0`)
      .get(id);
    return row === undefined ? null : runtimeFrom(row);
  }

  inWorkspace(workspaceId: string): PairedRuntime[] {
    return this.db
      .prepare(
        `SELECT ${columns} FROM runtimes
         WHERE workspace_id = ? AND removed = 0 ORDER BY paired_at`,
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
    this.db
      .prepare("UPDATE runtimes SET shared = 0, removed = 1 WHERE id = ?")
      .run(id);
    this.db
      .prepare("DELETE FROM runtimes WHERE id = ? AND computer_hash IS NULL")
      .run(id);
  }

  private isMember(of: { workspaceId: string; ownerId: string }): boolean {
    const member = this.db
      .prepare("SELECT 1 FROM members WHERE workspace_id = ? AND user_id = ?")
      .get(of.workspaceId, of.ownerId);
    return member !== undefined;
  }

  private keep(pairing: Pairing): Paired {
    const known = this.sameComputer(pairing);
    const token = newToken();
    const id =
      known === null
        ? this.add(pairing, token)
        : this.bringBack(known.id, pairing, token);
    const runtime = this.get(id);
    if (runtime === null) throw new Error("The computer was not kept");
    return { runtime, token };
  }

  private add(pairing: Pairing, token: string): string {
    const id = pairing.id ?? randomUUID();
    this.db
      .prepare(
        `INSERT INTO runtimes
           (id, token_hash, owner_id, workspace_id, name, public_key, computer_hash, paired_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        hashToken(token),
        pairing.ownerId,
        pairing.workspaceId,
        pairing.name,
        pairing.publicKey,
        pairing.computerHash,
        this.now(),
      );
    return id;
  }

  private bringBack(id: string, pairing: Pairing, token: string): string {
    this.db
      .prepare(
        "UPDATE runtimes SET token_hash = ?, name = ?, public_key = ?, shared = 0, removed = 0 WHERE id = ?",
      )
      .run(hashToken(token), pairing.name, pairing.publicKey, id);
    return id;
  }
}
