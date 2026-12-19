import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { workspaceNameKey } from "@conotes/protocol";
import type { HomeView, WorkspaceRef } from "@conotes/protocol";
import {
  adoptFolder,
  answerPlaces,
  ComputerSettings,
  conotesHome,
  listFolder,
  loadConnections,
  mirrorStateFolder,
  PlacesStore,
} from "@conotes/runtime";
import type { CatalogAgent, Runtime, ToolBridge } from "@conotes/runtime";
import { ApiRefusal, LockHeld, Plugins, startServer } from "@conotes/server";
import type { HostOptions, LocalHome, RunningServer } from "@conotes/server";
import { readOrCreateBrowserKey } from "./browserKey";
import { JoinedServers } from "./joinedServers";
import { rememberAddress } from "./localAddress";
import { openLocalWorkspace } from "./localWorkspace";
import type { LocalWorkspace } from "./localWorkspace";
import { setStateAside } from "./movedFolder";
import {
  folderToOpen,
  settleWorkspaceFile,
  makeWorkspaceFolder,
  refuseUnsafeFolder,
  statOrNull,
  suggestedName,
  workspaceIdIn,
} from "./workspaceFolders";
import { WorkspaceMoves } from "./workspaceMoves";
import { WorkspaceList } from "./workspaceList";

export interface LocalAppOptions {
  port: number;
  home: string;
  here: string;
  folder?: string;
  webAppFolder: string;
  requireWebApp?: (folder: string) => Promise<string>;
  hostOptions?: HostOptions;
  toolBridge: ToolBridge;
  catalog?: readonly CatalogAgent[];
  pollMs?: number;
  localOnly?: boolean;
  openBrowser?: (url: string) => void;
}

export interface LocalApp extends RunningServer {
  link: string;
  runtimeOf: (workspaceId: string) => Promise<Runtime | null>;
}

async function hasJobs(folder: string): Promise<boolean> {
  const names = await readdir(join(folder, ".conotes", "jobs")).catch(() => []);
  return names.some((name) => name.endsWith(".md"));
}

export async function startLocalApp(
  options: LocalAppOptions,
): Promise<LocalApp> {
  const defaultLocation = join(options.home, "CoNotes");
  const list = await WorkspaceList.load(options.home);
  const places = new PlacesStore(options.home);
  const plugins = new Plugins({
    home: conotesHome(options.home),
    folderPerPerson: false,
    webAppFolder: options.webAppFolder,
  });
  const opened = new Map<string, Promise<LocalWorkspace>>();
  const renamed = new Map<string, string>();
  const computer = await ComputerSettings.of(options.home);
  const localOnly = options.localOnly === true;
  const openBrowser = options.openBrowser ?? (() => undefined);
  let relist = (): void => undefined;
  const servers = new JoinedServers({
    home: options.home,
    computer,
    mirrorRoot: defaultLocation,
    toolBridge: options.toolBridge,
    catalog: options.catalog,
    pollMs: options.pollMs,
    openBrowser,
    places,
    plugins,
    localOnly,
    changed: () => {
      relist();
    },
  });
  const moves = new WorkspaceMoves({
    home: options.home,
    computerName: () => computer.current.name,
    openBrowser,
    pollMs: options.pollMs,
    close: async (folder) => {
      const opening = opened.get(folder);
      opened.delete(folder);
      await (await opening)?.close();
    },
    reopen: async (workspaceId) => {
      await openListed(workspaceId);
    },
    forget: (workspaceId) => list.forget(workspaceId),
    changed: () => {
      relist();
    },
    sync: async (connection, uploaded) => {
      const { folder, runtimeId } = connection;
      await setStateAside(folder);
      const state = mirrorStateFolder(options.home, runtimeId);
      await adoptFolder(state, folder, uploaded).catch((error: unknown) => {
        console.error(`Could not record what ${folder} holds`, error);
      });
      await servers.joinPaired([connection], "remote");
    },
  });
  const openFolder = async (folder: string): Promise<LocalWorkspace> => {
    if (moves.copying(folder)) {
      throw new ApiRefusal("conflict", "This workspace is moving to a server");
    }
    const known = opened.get(folder);
    if (known !== undefined) return known;
    const opening = (async () => {
      const id = await workspaceIdIn(folder);
      const listed = id === null ? null : list.byId(id);
      const newId =
        listed !== null &&
        listed.folder !== folder &&
        (await workspaceIdIn(listed.folder)) === id;
      const renamedFrom = await settleWorkspaceFile(folder, {
        newId,
        takenNames: list
          .all()
          .filter((item) => item.folder !== folder && (newId || item.id !== id))
          .map((item) => item.name),
      });
      const workspace = await openLocalWorkspace(folder, {
        home: options.home,
        toolBridge: options.toolBridge,
        catalog: options.catalog,
        hostOptions: { plugins, ...options.hostOptions },
        places,
      }).catch((error: unknown) => {
        if (!(error instanceof LockHeld)) throw error;
        throw new ApiRefusal(
          "conflict",
          `Another CoNotes (process ${String(error.pid)}) has this workspace open. Close it there, then try again.`,
        );
      });
      if (renamedFrom !== null) renamed.set(workspace.host.id, renamedFrom);
      return workspace;
    })();
    opened.set(folder, opening);
    opening.catch(() => opened.delete(folder));
    const workspace = await opening;
    await list.remember({
      id: workspace.host.id,
      name: workspace.host.name,
      folder,
    });
    return workspace;
  };
  const openListed = async (
    workspaceId: string,
  ): Promise<LocalWorkspace | null> => {
    const listed = list.byId(workspaceId);
    if (listed === null || moves.copying(listed.folder)) return null;
    const known = opened.get(listed.folder);
    if (known !== undefined) return known;
    if ((await workspaceIdIn(listed.folder)) !== workspaceId) return null;
    return openFolder(listed.folder);
  };
  const refuse = async (folder: string): Promise<void> => {
    const mirrors = Object.values(await loadConnections(options.home)).flatMap(
      (connection) =>
        connection.folder === undefined
          ? []
          : [{ server: connection.server, folder: connection.folder }],
    );
    await refuseUnsafeFolder(folder, options.home, mirrors);
  };
  const openExisting = async (folder: string): Promise<WorkspaceRef> => {
    const workspaceId = (await openFolder(await folderToOpen(folder, refuse)))
      .host.id;
    const renamedFrom = renamed.get(workspaceId);
    renamed.delete(workspaceId);
    return renamedFrom === undefined
      ? { workspaceId }
      : { workspaceId, renamedFrom };
  };
  const localTeams = () =>
    servers.local().filter(({ host }) => list.byId(host.id) === null);
  const localTeam = (id: string) =>
    localTeams().find(({ host }) => host.id === id);
  const home: LocalHome = {
    upstream: (host) => {
      const team = localTeams().find((item) => item.host === host);
      if (!team) return undefined;
      const { server, token } = team.connection;
      return { server, token, signal: team.signal, chats: team.chats };
    },
    workspaces: () => [
      ...localTeams().map(({ host }) => ({
        id: host.id,
        name: host.name,
        private: false,
      })),
      ...list
        .all()
        .filter(
          (item) =>
            !moves.copying(item.folder) &&
            existsSync(join(item.folder, ".conotes", "workspace.json")),
        )
        .map((item) => ({ id: item.id, name: item.name, private: true })),
    ],
    open: async (workspaceId) =>
      localTeam(workspaceId)?.host ??
      (await openListed(workspaceId))?.host ??
      null,
    view: async (): Promise<HomeView> => ({
      homeFolder: options.home,
      here: options.here,
      defaultLocation,
      suggestedName: await suggestedName(
        defaultLocation,
        list.all().map((item) => item.name),
      ),
      workspaces: await Promise.all(
        list.all().map(async (item) => ({
          id: item.id,
          name: item.name,
          folder: item.folder,
          missing: !(await statOrNull(item.folder))?.isDirectory(),
        })),
      ),
      servers: servers.view(),
      moves: moves.view(),
      ...(localOnly ? { localOnly } : {}),
    }),
    createWorkspace: async (request) => {
      const taken = list
        .all()
        .some(
          (item) =>
            workspaceNameKey(item.name) === workspaceNameKey(request.name),
        );
      if (taken) {
        throw new ApiRefusal(
          "conflict",
          `You already have a workspace called “${request.name.trim()}”. Choose another name.`,
        );
      }
      const folder = await makeWorkspaceFolder(
        request.location,
        request.name,
        defaultLocation,
        refuse,
      );
      return (await openFolder(folder)).host.id;
    },
    openFolder: (request) => openExisting(request.folder),
    forgetWorkspace: (workspaceId) => list.forget(workspaceId),
    listFolder: (request) => listFolder(request, options.home),
    joinServer: (request) => servers.join(request),
    leaveServer: (server) => servers.leave(server),
    configureServer: (request) => servers.configure(request),
    setServerMode: (request) => servers.setMode(request),
    moveWorkspace: async (request) => {
      const workspace = await openListed(request.workspaceId);
      if (workspace === null) {
        throw new ApiRefusal("not-found", "No such workspace on this computer");
      }
      const { name, folder } = workspace.host;
      await moves.start(request, { name, folder });
    },
    clearMove: (workspaceId) => {
      moves.clear(workspaceId);
    },
    places: (request) => {
      const known =
        request.server === "local"
          ? list.byId(request.workspaceId) !== null ||
            localTeam(request.workspaceId) !== undefined
          : servers
              .view()
              .some(
                (joined) =>
                  joined.state === "joined" &&
                  joined.server === request.server &&
                  joined.workspaceId === request.workspaceId,
              );
      if (!known) {
        throw new ApiRefusal("not-found", "No such workspace on this computer");
      }
      return answerPlaces(places, request, options.home);
    },
  };
  const startFolder =
    options.folder === undefined ? null : await openExisting(options.folder);
  for (const item of list.all()) {
    if (await hasJobs(item.folder)) {
      await openListed(item.id).catch((error: unknown) => {
        console.error(
          `Could not open ${basename(item.folder)} to run its jobs`,
          error,
        );
      });
    }
  }
  try {
    const webAppFolder =
      (await options.requireWebApp?.(options.webAppFolder)) ??
      options.webAppFolder;
    const server = await startServer({
      webAppFolder,
      host: "127.0.0.1",
      port: options.port,
      home,
      plugins,
      key: await readOrCreateBrowserKey(options.home),
    });
    relist = server.relist;
    await servers.start(`${server.url}/`);
    const start = startFolder === null ? "/" : `/w/${startFolder.workspaceId}`;
    const address = await rememberAddress(options.home, server.url);
    return {
      ...server,
      link: `${server.url}${start}`,
      runtimeOf: async (workspaceId) =>
        localTeam(workspaceId)?.runtime ??
        (await openListed(workspaceId))?.runtime ??
        null,
      close: async () => {
        moves.close();
        await address.forget();
        await server.close();
        await servers.close();
        for (const workspace of await Promise.allSettled(opened.values())) {
          if (workspace.status === "fulfilled") await workspace.value.close();
        }
      },
    };
  } catch (error) {
    await servers.close();
    for (const workspace of await Promise.allSettled(opened.values())) {
      if (workspace.status === "fulfilled") await workspace.value.close();
    }
    throw error;
  }
}
