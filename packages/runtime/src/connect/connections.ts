import { generateKeyPairSync, randomUUID } from "node:crypto";
import { chmod, mkdir, open, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { connectionsFileSchema } from "@conotes/protocol";
import type { Connection, ConnectionsFile } from "@conotes/protocol";
import type { z } from "zod";
import { conotesHome } from "../settings/runtimeSettings";

export interface KeyPair {
  publicKey: string;
  privateKey: string;
}

function connectionsPath(home: string): string {
  return join(conotesHome(home), "connections.json");
}

export function serverOrigin(server: string): string {
  return new URL(server).origin;
}

export function newKeyPair(): KeyPair {
  const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  return {
    publicKey: pair.publicKey
      .export({ type: "spki", format: "der" })
      .toString("base64"),
    privateKey: pair.privateKey
      .export({ type: "pkcs8", format: "der" })
      .toString("base64"),
  };
}

export async function readOwnerOnly<T>(
  path: string,
  schema: z.ZodType<T>,
): Promise<T | null> {
  try {
    const file = await open(path, "r").catch((error: unknown) => {
      const missing =
        error instanceof Error && "code" in error && error.code === "ENOENT";
      if (missing) return null;
      throw error;
    });
    if (file === null) return null;
    try {
      if (((await file.stat()).mode & 0o077) !== 0) await file.chmod(0o600);
      return schema.parse(JSON.parse(await file.readFile("utf8")));
    } finally {
      await file.close();
    }
  } catch (error) {
    throw new Error(`Could not read ${path}: ${String(error)}`, {
      cause: error,
    });
  }
}

async function readConnections(home: string): Promise<ConnectionsFile> {
  return (
    (await readOwnerOnly(connectionsPath(home), connectionsFileSchema)) ?? {}
  );
}

export async function writeOwnerOnly(
  home: string,
  path: string,
  value: unknown,
): Promise<void> {
  await mkdir(conotesHome(home), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${randomUUID()}`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, {
    mode: 0o600,
  });
  await chmod(temporary, 0o600);
  await rename(temporary, path);
}

async function writeConnections(
  home: string,
  connections: ConnectionsFile,
): Promise<void> {
  await writeOwnerOnly(home, connectionsPath(home), connections);
}

export async function loadConnection(
  home: string,
  server: string,
): Promise<Connection | null> {
  return (await readConnections(home))[serverOrigin(server)] ?? null;
}

export async function saveConnection(
  home: string,
  connection: Connection,
): Promise<void> {
  const connections = await readConnections(home);
  await writeConnections(home, {
    ...connections,
    [serverOrigin(connection.server)]: connection,
  });
}

export async function forgetConnection(
  home: string,
  server: string,
): Promise<void> {
  const connections = await readConnections(home);
  const origin = serverOrigin(server);
  await writeConnections(
    home,
    Object.fromEntries(
      Object.entries(connections).filter(([known]) => known !== origin),
    ),
  );
}
