import { createHash, randomBytes } from "node:crypto";
import { chmod, open, rm } from "node:fs/promises";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { migrations } from "./migrations";

export type Row = Record<string, SQLOutputValue>;

export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function textOf(row: Row, column: string): string {
  const value = row[column];
  if (typeof value !== "string") throw new Error(`${column} is not text`);
  return value;
}

export function textOrNull(row: Row, column: string): string | null {
  const value = row[column];
  return value === null ? null : textOf(row, column);
}

export function numberOf(row: Row, column: string): number {
  const value = row[column];
  if (typeof value !== "number") throw new Error(`${column} is not a number`);
  return value;
}

export function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

async function createPrivateFile(path: string): Promise<void> {
  const handle = await open(path, "a", 0o600);
  await handle.close();
  await chmod(path, 0o600);
}

function migrate(db: DatabaseSync): void {
  const row = db.prepare("PRAGMA user_version").get();
  const applied = row === undefined ? 0 : numberOf(row, "user_version");
  if (applied > migrations.length) {
    throw new Error("This database was made by a newer version of CoNotes");
  }
  migrations.slice(applied).forEach((step, index) => {
    inTransaction(db, () => {
      if (typeof step === "string") db.exec(step);
      else step(db);
      db.exec(`PRAGMA user_version = ${String(applied + index + 1)}`);
    });
  });
}

export async function openDatabase(path: string): Promise<DatabaseSync> {
  await createPrivateFile(path);
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(path);
  try {
    const mode = db.prepare("PRAGMA journal_mode = WAL").get();
    if (mode === undefined || textOf(mode, "journal_mode") !== "wal") {
      throw new Error("The database could not switch to WAL mode");
    }
    db.exec("PRAGMA foreign_keys = ON");
    db.exec("PRAGMA busy_timeout = 5000");
    migrate(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export async function copyDatabase(
  db: DatabaseSync,
  path: string,
): Promise<void> {
  const handle = await open(path, "wx", 0o600);
  await handle.close();
  try {
    db.prepare("VACUUM INTO ?").run(path);
  } catch (error) {
    await rm(path, { force: true });
    throw error;
  }
}
