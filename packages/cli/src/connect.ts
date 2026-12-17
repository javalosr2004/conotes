import { isAbsolute, join, relative } from "node:path";
import type { Connection, RuntimeToServerMessage } from "@conotes/protocol";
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
  saveSettings,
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
  name?: string;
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

// eslint-disable-next-line no-control-regex
const unsafeCharacters = /[/\\:*?"<>|\u0000-\u001f\u007f]/g;

export function mirrorFolderIn(
  mirrorRoot: string,
  connection: Pick<Connection, "workspaceId" | "workspaceName">,
): string {
  const cleaned = connection.workspaceName
    .normalize("NFC")
    .replace(unsafeCharacters, "-")
    .replace(/^[\s.]+/, "")
    .replace(/[\s.]+$/, "")
    .slice(0, 120)
    .trimEnd();
  const folder = join(
    mirrorRoot,
    cleaned === "" ? connection.workspaceId : cleaned,
  );
  const inside = relative(mirrorRoot, folder);
  if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) {
    throw new Error(
      `The workspace name ${JSON.stringify(connection.workspaceName)} cannot be a folder in ${mirrorRoot}`,
    );
  }
  return folder;
}

function fileUrl(connection: Connection, path: string): string {
  const parts = path.split("/").map((part) => encodeURIComponent(part));
  return `${connection.server}/files/${connection.workspaceId}/${parts.join("/")}`;
}

async function fileRequest(
  connection: Connection,
  path: string,
  upload?: { bytes: Buffer; base: string | null },
): Promise<Buffer> {
  const response = await fetch(fileUrl(connection, path), {
    method: upload === undefined ? "GET" : "PUT",
    headers: {
      Authorization: `Bearer ${connection.token}`,
      ...(upload?.base == null ? {} : { "X-CoNotes-Base": upload.base }),
    },
    ...(upload === undefined ? {} : { body: upload.bytes }),
  });
  if (!response.ok) {
    throw new Error(`${path}: the server answered ${String(response.status)}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

export async function connect(
  options: ConnectOptions,
): Promise<ConnectedRuntime> {
  const loaded = await loadSettings(options.home);
  const settings =
    options.name === undefined ? loaded : { ...loaded, name: options.name };
  if (settings !== loaded) await saveSettings(options.home, settings);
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
  const send = (message: RuntimeToServerMessage): void => {
    link?.send(message);
  };
  const mirror = await Mirror.open({
    folder: options.folder ?? mirrorFolderIn(options.mirrorRoot, connection),
    stateFolder: join(
      conotesHome(options.home),
      "mirrors",
      connection.runtimeId,
    ),
    send,
    fetchFile: (path) => fileRequest(connection, path),
    uploadFile: async (path, bytes, base) => {
      await fileRequest(connection, path, { bytes, base });
    },
    ...(options.settleMs === undefined ? {} : { settleMs: options.settleMs }),
  });
  const runtime = await Runtime.start({
    folder: mirror.folder,
    home: options.home,
    send,
    toolBridge: options.toolBridge,
    id: connection.runtimeId,
    mirror,
    keys: {
      publicKey: connection.publicKey,
      privateKey: connection.privateKey,
    },
    ...(options.catalog === undefined ? {} : { catalog: options.catalog }),
  });
  const ended = new Promise<"revoked" | "closed">((resolve) => {
    link = linkToServer({
      server: connection.server,
      token: connection.token,
      opened: () => {
        runtime.hello();
        mirror.connected();
      },
      receive: (message) => {
        runtime.receive(message);
      },
      ended: resolve,
    });
  });
  void ended.then(async (reason) => {
    if (reason === "revoked")
      await forgetConnection(options.home, options.server);
  });
  return {
    connection,
    runtime,
    mirror,
    ended,
    close: async () => {
      link?.close();
      await runtime.close();
      await mirror.saved();
    },
  };
}
