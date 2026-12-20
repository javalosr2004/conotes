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

function keyIn(connections: ConnectionsFile, address: string): string {
  return address in connections ? address : serverOrigin(address);
}

export async function joinedAs(home: string, address: string): Promise<string> {
  return keyIn(await loadConnections(home), address);
}

export async function loadConnection(
  home: string,
  address: string,
): Promise<Connection | null> {
  const connections = await loadConnections(home);
  return connections[keyIn(connections, address)] ?? null;
}

export function saveConnection(
  home: string,
  connection: Connection,
  address = serverOrigin(connection.server),
): Promise<void> {
  return changeConnections(home, (connections) => ({
    ...connections,
    [address]: connection,
  }));
}

export function forgetConnection(
  home: string,
  address: string,
  token?: string,
): Promise<void> {
  return changeConnections(home, (connections) =>
    address in connections &&
    (token === undefined || connections[address]?.token === token)
      ? Object.fromEntries(
          Object.entries(connections).filter(([known]) => known !== address),
        )
      : null,
  );
}

export function recordMirrorFolder(
  home: string,
  address: string,
  folder: string,
): Promise<void> {
  return changeConnections(home, (connections) => {
    const known = connections[address];
    if (known === undefined || known.folder === folder) return null;
    return { ...connections, [address]: { ...known, folder } };
  });
}
