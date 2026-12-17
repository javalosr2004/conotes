import { isAbsolute, join, relative } from "node:path";
import type { Connection, RuntimeToServerMessage } from "@conotes/protocol";
import {
  Mirror,
  PersonMirrors,
  PlacesStore,
  Runtime,
  conotesHome,
  forgetConnection,
  linkToServer,
  loadConnection,
  loadSettings,
  pair,
  saveConnection,
  saveSettings,
  withMirror,
} from "@conotes/runtime";
import { workspaceIdIn } from "./home/workspaceFolders";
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
  signal?: AbortSignal;
  showPairing: (prompt: PairingPrompt) => void;
  places?: PlacesStore;
}

export interface ConnectedRuntime {
  connection: Connection;
  runtime: Runtime;
  mirror: Mirror;
  online: () => boolean;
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

async function freeMirrorFolder(
  mirrorRoot: string,
  connection: Connection,
): Promise<string> {
  const plain = mirrorFolderIn(mirrorRoot, connection);
  const host = new URL(connection.server).host.replace(/:/g, " ");
  for (let count = 1; ; count += 1) {
    const folder =
      count === 1
        ? plain
        : `${plain} (${host}${count === 2 ? "" : ` ${String(count - 1)}`})`;
    const holder = await workspaceIdIn(folder);
    if (holder === null || holder === connection.workspaceId) return folder;
  }
}

function fileUrl(connection: Connection, path: string): string {
  const parts = path.split("/").map((part) => encodeURIComponent(part));
  return `${connection.server}/files/${connection.workspaceId}/${parts.join("/")}`;
}

async function fileRequest(
  connection: Connection,
  person: string | undefined,
  path: string,
  upload?: { bytes: Buffer; base: string | null },
): Promise<Buffer> {
  const response = await fetch(fileUrl(connection, path), {
    method: upload === undefined ? "GET" : "PUT",
    headers: {
      Authorization: `Bearer ${connection.token}`,
      ...(upload?.base == null ? {} : { "X-CoNotes-Base": upload.base }),
      ...(person === undefined ? {} : { "X-CoNotes-Mirror": person }),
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
      options.signal,
    ));
  await saveConnection(options.home, connection);
  let link: ServerLink | null = null;
  const send = (message: RuntimeToServerMessage): void => {
    link?.send(message);
  };
  const mirrorOptions = (person: string | undefined) => ({
    send: (message: RuntimeToServerMessage) => {
      send(withMirror(message, person));
    },
    fetchFile: (path: string) => fileRequest(connection, person, path),
    uploadFile: async (path: string, bytes: Buffer, base: string | null) => {
      await fileRequest(connection, person, path, { bytes, base });
    },
    ...(options.settleMs === undefined ? {} : { settleMs: options.settleMs }),
  });
  const stateRoot = join(
    conotesHome(options.home),
    "mirrors",
    connection.runtimeId,
  );
  const mirror = await Mirror.open({
    folder:
      options.folder ??
      (await freeMirrorFolder(options.mirrorRoot, connection)),
    stateFolder: stateRoot,
    ...mirrorOptions(undefined),
  });
  const people = new PersonMirrors({
    root: join(conotesHome(options.home), "people", connection.runtimeId),
    stateRoot,
    open: (person, folder, stateFolder) =>
      Mirror.open({ folder, stateFolder, ...mirrorOptions(person) }),
  });
  const runtime = await Runtime.start({
    folder: mirror.folder,
    home: options.home,
    send,
    toolBridge: options.toolBridge,
    id: connection.runtimeId,
    mirror,
    people,
    places: {
      store: options.places ?? new PlacesStore(options.home),
      server: new URL(connection.server).origin,
      workspaceId: connection.workspaceId,
    },
    keys: {
      publicKey: connection.publicKey,
      privateKey: connection.privateKey,
    },
    ...(options.catalog === undefined ? {} : { catalog: options.catalog }),
  });
  let online = false;
  const ended = new Promise<"revoked" | "closed">((resolve) => {
    link = linkToServer({
      server: connection.server,
      token: connection.token,
      dropped: () => {
        online = false;
      },
      opened: () => {
        online = true;
        runtime.hello();
        mirror.connected();
        people.connected();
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
    online: () => online,
    ended,
    close: async () => {
      link?.close();
      await runtime.close();
      await mirror.saved();
    },
  };
}
