import { generateKeyPairSync, randomUUID } from "node:crypto";
import { chmod, mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { connectionsFileSchema } from "@conotes/protocol";
import type { Connection, ConnectionsFile } from "@conotes/protocol";
import { readOwnerOnly } from "../settings/jsonFile";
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

const writes = new Map<string, Promise<unknown>>();

function changeConnections(
  home: string,
  change: (connections: ConnectionsFile) => ConnectionsFile | null,
): Promise<void> {
  const path = connectionsPath(home);
  const write = (writes.get(path) ?? Promise.resolve())
    .catch(() => undefined)
    .then(async () => {
      const read = await readOwnerOnly(path, connectionsFileSchema);
      const changed = change(read ?? {});
      if (changed !== null) await writeOwnerOnly(home, path, changed);
    });
  writes.set(path, write);
  return write;
}

export async function loadConnections(home: string): Promise<ConnectionsFile> {
  const path = connectionsPath(home);
  await writes.get(path)?.catch(() => undefined);
  return (await readOwnerOnly(path, connectionsFileSchema)) ?? {};
}

export async function loadConnection(
  home: string,
  server: string,
): Promise<Connection | null> {
  return (await loadConnections(home))[serverOrigin(server)] ?? null;
}

export function saveConnection(
  home: string,
  connection: Connection,
): Promise<void> {
  return changeConnections(home, (connections) => ({
    ...connections,
    [serverOrigin(connection.server)]: connection,
  }));
}

export function forgetConnection(home: string, server: string): Promise<void> {
  const origin = serverOrigin(server);
  return changeConnections(home, (connections) =>
    origin in connections
      ? Object.fromEntries(
          Object.entries(connections).filter(([known]) => known !== origin),
        )
      : null,
  );
}

export function recordMirrorFolder(
  home: string,
  server: string,
  folder: string,
): Promise<void> {
  const origin = serverOrigin(server);
  return changeConnections(home, (connections) => {
    const known = connections[origin];
    if (known === undefined || known.folder === folder) return null;
    return { ...connections, [origin]: { ...known, folder } };
  });
}
