import { generateKeyPairSync } from "node:crypto";
import { join } from "node:path";
import { connectionsFileSchema, serverOriginOf } from "@conotes/protocol";
import type { Connection, ConnectionsFile } from "@conotes/protocol";
import { changeOwnerOnly, readOwnerOnly } from "../settings/jsonFile";
import { conotesHome } from "../settings/runtimeSettings";

export interface KeyPair {
  publicKey: string;
  privateKey: string;
}

function connectionsPath(home: string): string {
  return join(conotesHome(home), "connections.json");
}

export function serverOrigin(server: string): string {
  const origin = serverOriginOf(server);
  if (origin === null) throw new Error(`${server} is not a server address`);
  return origin;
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

function changeConnections(
  home: string,
  change: (connections: ConnectionsFile) => ConnectionsFile | null,
): Promise<void> {
  return changeOwnerOnly(
    connectionsPath(home),
    connectionsFileSchema,
    (read) => ({
      file: change(read ?? {}),
      result: undefined,
    }),
  );
}

export async function loadConnections(home: string): Promise<ConnectionsFile> {
  return (
    (await readOwnerOnly(connectionsPath(home), connectionsFileSchema)) ?? {}
  );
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
