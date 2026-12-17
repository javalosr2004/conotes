import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { workspaceNameKey } from "@conotes/protocol";
import type { HomeView, LaunchCommand, WorkspaceRef } from "@conotes/protocol";
import {
  answerPlaces,
  ComputerSettings,
  listFolder,
  loadConnections,
  PlacesStore,
} from "@conotes/runtime";
import type { CatalogAgent, Runtime, ToolBridge } from "@conotes/runtime";
import { ApiRefusal, LockHeld, startServer } from "@conotes/server";
import type { HostOptions, LocalHome, RunningServer } from "@conotes/server";
import { readOrCreateBrowserKey } from "./browserKey";
import { JoinedServers } from "./joinedServers";
import { rememberAddress } from "./localAddress";
import { openLocalWorkspace } from "./localWorkspace";
import type { LocalWorkspace } from "./localWorkspace";
import {
  folderToOpen,
  settleWorkspaceFile,
  makeWorkspaceFolder,
  refuseUnsafeFolder,
  statOrNull,
  suggestedName,
  workspaceIdIn,
} from "./workspaceFolders";
import { WorkspaceList } from "./workspaceList";

export interface LocalAppOptions {
  port: number;
  home: string;
  here: string;
  folder?: string;
  webAppFolder: string;
  command: LaunchCommand;
  requireWebApp?: (folder: string) => Promise<string>;
  hostOptions?: HostOptions;
  toolBridge: ToolBridge;
  catalog?: readonly CatalogAgent[];
  pollMs?: number;
  openBrowser?: (url: string) => void;
}

export interface LocalApp extends RunningServer {
  start: string;
  openLink: (path?: string) => string;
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
  const opened = new Map<string, Promise<LocalWorkspace>>();
  const renamed = new Map<string, string>();
  const servers = new JoinedServers({
    home: options.home,
    computer: await ComputerSettings.of(options.home),
    mirrorRoot: defaultLocation,
    toolBridge: options.toolBridge,
    catalog: options.catalog,
    pollMs: options.pollMs,
    openBrowser: options.openBrowser ?? (() => undefined),
    places,
  });
  const openFolder = async (folder: string): Promise<LocalWorkspace> => {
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
        hostOptions: options.hostOptions,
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
    if (listed === null) return null;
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
  const home: LocalHome = {
    workspaces: () =>
      list
        .all()
        .filter((item) =>
          existsSync(join(item.folder, ".conotes", "workspace.json")),
        )
        .map((item) => ({ id: item.id, name: item.name, private: true })),
    open: async (workspaceId) => (await openListed(workspaceId))?.host ?? null,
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
    joinServer: (server) => servers.join(server),
    leaveServer: (server) => servers.leave(server),
    configureServer: (request) => servers.configure(request),
    places: (request) => {
      const known =
        request.server === "local"
          ? list.byId(request.workspaceId) !== null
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
      key: await readOrCreateBrowserKey(options.home),
      command: options.command,
    });
    await servers.start(`${server.url}/`);
    const start = startFolder === null ? "/" : `/w/${startFolder.workspaceId}`;
    const address = await rememberAddress(options.home, server.url);
    return {
      ...server,
      start,
      openLink: (path = start) => server.openLink(path),
      runtimeOf: async (workspaceId) =>
        (await openListed(workspaceId))?.runtime ?? null,
      close: async () => {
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
