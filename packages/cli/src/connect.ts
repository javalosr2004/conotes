import type { Plugins } from "@conotes/server";
import { TeamEdits } from "@conotes/server";
import { mirrorReport, mirrorUpdate, stateFolderName } from "@conotes/core";
import { mkdir, readdir } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import type { Connection, RuntimeToServerMessage } from "@conotes/protocol";
import {
  ComputerSettings,
  Mirror,
  PersonMirrors,
  PlacesStore,
  Runtime,
  computerHeader,
  conotesHome,
  joinedAs,
  linkToServer,
  loadConnection,
  mirrorStateFolder,
  pair,
  recordMirrorFolder,
  resumeFolder,
  serverOrigin,
  withMirror,
} from "@conotes/runtime";
import type {
  CatalogAgent,
  PairingPrompt,
  LinkEnd,
  ServerLink,
  ToolBridge,
} from "@conotes/runtime";
import { openLocalWorkspace } from "./home/localWorkspace";
import type { LocalWorkspace } from "./home/localWorkspace";
import { leaveServer, saveJoined } from "./home/leaveAndReturn";

export interface ConnectOptions {
  server: string;
  home: string;
  mirrorRoot: string;
  folder?: string;
  name?: string;
  localApp?: string;
  localOnly?: boolean;
  toolBridge: ToolBridge;
  catalog?: readonly CatalogAgent[];
  pollMs?: number;
  settleMs?: number;
  signal?: AbortSignal;
  showPairing: (prompt: PairingPrompt) => void;
  places?: PlacesStore;
  plugins?: Plugins;
}

export interface ConnectedRuntime {
  connection: Connection;
  runtime: Runtime;
  local?: LocalWorkspace & { signal: AbortSignal };
  mirror: Mirror;
  online: () => boolean;
  remoteAllowed: () => boolean;
  ended: Promise<LinkEnd>;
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

async function emptyOrMissing(folder: string): Promise<boolean> {
  try {
    return (await readdir(folder)).length === 0;
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "ENOENT";
  }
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
    if (await emptyOrMissing(folder)) return folder;
  }
}

async function mirrorFolderOf(
  options: ConnectOptions,
  connection: Connection,
): Promise<string> {
  const chosen =
    options.folder === undefined ? undefined : resolve(options.folder);
  if (chosen === undefined || chosen === connection.folder) {
    return (
      connection.folder ??
      (await freeMirrorFolder(options.mirrorRoot, connection))
    );
  }
  if (!(await emptyOrMissing(chosen))) {
    throw new Error(
      `${chosen} already holds files. Choose a new or empty folder for the copy of ${connection.workspaceName}`,
    );
  }
  return chosen;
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

async function pairAndSave(
  options: ConnectOptions,
  name: string,
): Promise<Connection> {
  const paired = await pair(
    options.home,
    options.server,
    name,
    options.showPairing,
    options.pollMs,
    options.signal,
  );
  return saveJoined(options.home, paired, serverOrigin(paired.server));
}

export async function connect(
  options: ConnectOptions,
): Promise<ConnectedRuntime> {
  const computer = await ComputerSettings.of(options.home);
  const { name } = options;
  if (name !== undefined) {
    await computer.change((settings) => ({ ...settings, name }));
  }
  const connection =
    (await loadConnection(options.home, options.server)) ??
    (await pairAndSave(options, computer.current.name));
  const address = await joinedAs(options.home, options.server);
  const localMode =
    options.localOnly === true ||
    computer.current.servers[address]?.mode === "local";
  let link: ServerLink | null = null;
  const send = (message: RuntimeToServerMessage): void => {
    if (localMode && !mirrorReport(message)) return;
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
  const stateRoot = mirrorStateFolder(options.home, connection.runtimeId);
  const mirrorFolder = await mirrorFolderOf(options, connection);
  if (
    mirrorFolder !== connection.folder ||
    (await emptyOrMissing(mirrorFolder))
  ) {
    await resumeFolder(stateRoot, mirrorFolder);
  }
  await recordMirrorFolder(options.home, address, mirrorFolder);
  const mirror = await Mirror.open({
    folder: mirrorFolder,
    stateFolder: stateRoot,
    localState: localMode,
    ...mirrorOptions(undefined),
  });
  const people = new PersonMirrors({
    root: join(conotesHome(options.home), "people", connection.runtimeId),
    stateRoot,
    open: (person, folder, stateFolder) =>
      Mirror.open({ folder, stateFolder, ...mirrorOptions(person) }),
  });
  const lifetime = new AbortController();
  const stateHome = join(
    conotesHome(options.home),
    "local",
    connection.runtimeId,
  );
  if (localMode)
    await mkdir(join(stateHome, stateFolderName), { recursive: true });
  let online = false;
  let remoteAllowed = true;
  const teamEdits = new TeamEdits(send, () => online);
  const local = localMode
    ? await openLocalWorkspace(mirror.folder, {
        mirror,
        localTeam: address,
        home: options.home,
        toolBridge: options.toolBridge,
        catalog: options.catalog,
        places: options.places ?? new PlacesStore(options.home),
        hostOptions: {
          identity: {
            id: connection.workspaceId,
            name: connection.workspaceName,
          },
          teamEdits,
          stateHome,
          ...(options.plugins ? { plugins: options.plugins } : {}),
          saveDelayMs: 40,
          saveMaxWaitMs: 200,
        },
      })
    : undefined;
  const runtime =
    local?.runtime ??
    (await Runtime.start({
      folder: mirror.folder,
      home: options.home,
      send,
      toolBridge: options.toolBridge,
      id: connection.runtimeId,
      server: address,
      ...(options.localApp === undefined ? {} : { localApp: options.localApp }),
      mirror,
      people,
      places: {
        store: options.places ?? new PlacesStore(options.home),
        server: serverOrigin(connection.server),
        workspaceId: connection.workspaceId,
      },
      keys: {
        publicKey: connection.publicKey,
        privateKey: connection.privateKey,
      },
      ...(options.catalog === undefined ? {} : { catalog: options.catalog }),
    }));
  const computerProof = await computerHeader(
    options.home,
    serverOrigin(connection.server),
  );
  const status = () => ({
    name: computer.current.name,
    local: false,
    folder: connection.workspaceName,
    permissionDefault: "ask" as const,
    agentHandoffs: 0,
    membersUnlimited: false,
    shared: false,
    maxTurns: 1,
    agents: [],
  });
  const stop = localMode
    ? computer.onChange(() => {
        send({ v: 1, type: "runtime.status", status: status() });
      })
    : undefined;
  const ended = new Promise<LinkEnd>((resolve) => {
    link = linkToServer({
      server: connection.server,
      token: connection.token,
      computer: localMode
        ? { ...computerProof, "X-Conotes-Mirror-Only": "1" }
        : computerProof,
      remote: (allowed) => {
        remoteAllowed = allowed;
      },
      dropped: () => {
        teamEdits.disconnect();
        online = false;
      },
      opened: () => {
        online = true;
        if (localMode)
          send({
            v: 1,
            type: "runtime.hello",
            runtimeId: connection.runtimeId,
            publicKey: connection.publicKey,
            status: status(),
          });
        else runtime.hello();
        teamEdits.connected();
        mirror.connected();
        if (!localMode) people.connected();
      },
      receive: (message) => {
        if (!localMode) runtime.receive(message);
        else {
          const update = mirrorUpdate(message);
          if (update?.type === "pageEdit.result") teamEdits.receive(update);
          else if (update) mirror.serverWrote(update);
        }
      },
      ended: resolve,
    });
  });
  void ended.then(async (reason) => {
    teamEdits.stop();
    if (reason === "revoked") {
      await leaveServer(options.home, address, connection.token);
    }
  });
  return {
    connection,
    runtime,
    ...(local ? { local: { ...local, signal: lifetime.signal } } : {}),
    mirror,
    online: () => online,
    remoteAllowed: () => remoteAllowed,
    ended,
    close: async () => {
      online = false;
      teamEdits.stop();
      lifetime.abort();
      link?.close();
      stop?.();
      if (local) {
        mirror.close();
        await local.close();
      } else await runtime.close();
      await mirror.saved();
    },
  };
}
