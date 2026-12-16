import { join } from "node:path";
import type { Connection, ServerToRuntimeMessage } from "@conotes/protocol";
import {
  Mirror,
  Runtime,
  conotesHome,
  forgetConnection,
  linkToServer,
  loadConnection,
  loadSettings,
  pair,
  saveConnection,
} from "@conotes/runtime";
import type {
  CatalogAgent,
  PairingPrompt,
  ServerLink,
  ToolBridge,
} from "@conotes/runtime";

export interface ConnectOptions {
  server: string;
  home: string;
  mirrorRoot: string;
  folder?: string;
  toolBridge: ToolBridge;
  catalog?: readonly CatalogAgent[];
  pollMs?: number;
  settleMs?: number;
  showPairing: (prompt: PairingPrompt) => void;
}

export interface ConnectedRuntime {
  connection: Connection;
  runtime: Runtime;
  mirror: Mirror;
  ended: Promise<"revoked" | "closed">;
  close: () => Promise<void>;
}

function fileUrl(connection: Connection, path: string): string {
  const parts = path.split("/").map((part) => encodeURIComponent(part));
  return `${connection.server}/files/${connection.workspaceId}/${parts.join("/")}`;
}

async function fileRequest(
  connection: Connection,
  path: string,
  body?: Buffer,
): Promise<Buffer> {
  const response = await fetch(fileUrl(connection, path), {
    method: body === undefined ? "GET" : "PUT",
    headers: { Authorization: `Bearer ${connection.token}` },
    ...(body === undefined ? {} : { body }),
  });
  if (!response.ok) {
    throw new Error(`${path}: the server answered ${String(response.status)}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

export async function connect(
  options: ConnectOptions,
): Promise<ConnectedRuntime> {
  const settings = await loadSettings(options.home);
  const connection =
    (await loadConnection(options.home, options.server)) ??
    (await pair(
      options.server,
      settings.name,
      options.showPairing,
      options.pollMs,
    ));
  await saveConnection(options.home, connection);
  let link: ServerLink | null = null;
  const early: ServerToRuntimeMessage[] = [];
  let runtime: Runtime | null = null;
  const mirror = await Mirror.open({
    folder:
      options.folder ?? join(options.mirrorRoot, connection.workspaceName),
    stateFolder: join(
      conotesHome(options.home),
      "mirrors",
      connection.runtimeId,
    ),
    send: (message) => link?.send(message),
    fetchFile: (path) => fileRequest(connection, path),
    uploadFile: async (path, bytes) => {
      await fileRequest(connection, path, bytes);
    },
    ...(options.settleMs === undefined ? {} : { settleMs: options.settleMs }),
  });
  let ended: (reason: "revoked" | "closed") => void = () => undefined;
  const endedPromise = new Promise<"revoked" | "closed">((resolve) => {
    ended = resolve;
  });
  link = linkToServer({
    server: connection.server,
    token: connection.token,
    opened: () => {
      runtime?.hello();
      mirror.connected();
    },
    receive: (message) => {
      if (runtime === null) early.push(message);
      else runtime.receive(message);
    },
    ended: (reason) => {
      ended(reason);
    },
  });
  const started = await Runtime.start({
    folder: mirror.folder,
    home: options.home,
    send: (message) => link.send(message),
    toolBridge: options.toolBridge,
    id: connection.runtimeId,
    mirror,
    ...(options.catalog === undefined ? {} : { catalog: options.catalog }),
  });
  runtime = started;
  for (const message of early.splice(0)) started.receive(message);
  void endedPromise.then(async (reason) => {
    if (reason === "revoked")
      await forgetConnection(options.home, options.server);
  });
  return {
    connection,
    runtime: started,
    mirror,
    ended: endedPromise,
    close: async () => {
      link.close();
      await started.close();
    },
  };
}
