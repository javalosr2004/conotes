import { answerPlugins, pruneRemovedUserPlugins } from "../http/plugins";
import { answerAddedFile } from "../http/addedFile";
import { Plugins } from "../plugins/plugins";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { chmod, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { readOrCreateSecret } from "../accounts/linkSecret";
import {
  checkClientAddressSource,
  clientAddress,
  RateLimit,
} from "../accounts/rateLimit";
import { ApiRefusal, sendJson, sendRefusal } from "../http/apiMessages";
import { WorkspaceNameTaken } from "../store/workspaces";
import { respondWithWebApp } from "../http/webAppFiles";
import { answerWebhook } from "../http/webhooks";
import { appAddress, appGrant, inAppScope } from "./appAddress";
import {
  requestedPath,
  respondWithWorkspaceFile,
} from "../http/workspaceFiles";
import { acceptSockets, accessEnded } from "../socket/acceptSockets";
import type { Connection } from "../socket/acceptSockets";
import { chatsHeader } from "../socket/teamPages";
import { openStore } from "../store/store";
import type { Store } from "../store/store";
import { takeLock } from "../workspace/lockFile";
import { WorkspaceHost } from "../workspace/workspaceHost";
import type { HostOptions } from "../workspace/workspaceHost";
import { answerAccessRequest } from "./accessRequests";
import { answerAccountRequest } from "./accountRoutes";
import { backUpTeam, copyTeamTo } from "./backup";
import type { PausedCopy } from "./backup";
import { answerBackups } from "./backupSocket";
import { answerMove, Moves } from "./moves";
import { Pairings } from "./pairings";
import {
  bearerOf,
  mirrorHeaderOf,
  pairedRuntimeOf,
  runtimeLinks,
} from "./runtimeSockets";
import { answerRules, rulesPath } from "./ruleRoutes";
import { answerRuntimeRequest } from "./runtimeRequests";
import { accessOf, visitorOf, workspacesOf } from "./team";
import {
  existingWorkspaceFolder,
  makeWorkspaceFolder,
  noteWorkspaceFolders,
  workspaceFolder,
  workspacesWithJobs,
} from "./workspaceFolders";
import type { Team } from "./team";
import { privateWelcomePage, teamspaceWelcomePage } from "./teamWelcome";
import { updatePath, updateRoutes } from "./updateRoutes";
import type { ServerUpdates } from "./updateRoutes";

export interface TeamServerOptions {
  dataFolder: string;
  webAppFolder: string;
  host: string;
  port: number;
  setupCode?: string | undefined;
  trustedProxy?: string | undefined;
  clientIpHeader?: string | undefined;
  publicUrl?: string | undefined;
  onOwnerSetUp?: ((owner: { name: string; email: string }) => void) | undefined;
  updates?: ServerUpdates | undefined;
  now?: () => number;
  hostOptions?: Omit<
    HostOptions,
    "accessOf" | "identity" | "accessRequests" | "nameOf"
  >;
}

export interface RunningTeamServer {
  url: string;
  link: string;
  close: () => Promise<void>;
  setupLink: string | null;
  store: Store;
  workspace: (workspaceId: string) => Promise<WorkspaceHost>;
}

function originOf(publicUrl: string): string {
  const origin = URL.parse(publicUrl)?.origin ?? "null";
  if (origin === "null") {
    throw new Error(
      `CONOTES_PUBLIC_URL must be an origin such as https://notes.example.com, not ${publicUrl}`,
    );
  }
  return origin;
}

function newSetupCode(): string {
  const text = randomBytes(15).toString("base64url");
  return [0, 5, 10, 15].map((at) => text.slice(at, at + 5)).join("-");
}

export async function startTeamServer(
  options: TeamServerOptions,
): Promise<RunningTeamServer> {
  const clientAddresses = {
    trustedProxy: options.trustedProxy ?? null,
    clientIpHeader: options.clientIpHeader ?? null,
  };
  checkClientAddressSource(clientAddresses);
  const publicOrigin =
    options.publicUrl === undefined ? null : originOf(options.publicUrl);
  const dataFolder = resolve(options.dataFolder);
  process.umask(0o077);
  await mkdir(join(dataFolder, "workspaces"), { recursive: true });
  await chmod(dataFolder, 0o700);
  await chmod(join(dataFolder, "workspaces"), 0o700);
  const releaseLock = await takeLock(join(dataFolder, "lock"));
  const store = await openStore(
    join(dataFolder, "conotes.db"),
    options.now,
  ).catch(async (error: unknown) => {
    await releaseLock();
    throw error;
  });
  await noteWorkspaceFolders(store, dataFolder);
  await pruneRemovedUserPlugins(dataFolder, store);
  const plugins = new Plugins({
    home: dataFolder,
    folderPerPerson: true,
    webAppFolder: resolve(options.webAppFolder),
  });
  const hosts = new Map<string, Promise<WorkspaceHost>>();
  let connections: ReadonlySet<Connection> = new Set();
  const open = (workspaceId: string): Promise<WorkspaceHost> => {
    const known = hosts.get(workspaceId);
    if (known !== undefined) return known;
    const record = store.workspaces.get(workspaceId);
    if (record === null) throw new Error(`No workspace ${workspaceId}`);
    const folder = workspaceFolder(dataFolder, workspaceId);
    const opening = existingWorkspaceFolder(store, dataFolder, workspaceId)
      .then(() =>
        WorkspaceHost.open(folder, {
          ...options.hostOptions,
          plugins,
          identity: { id: record.id, name: record.name },
          computers: store.runtimes.inWorkspace(workspaceId).map((paired) => ({
            runtime: paired,
            owner: {
              userId: paired.ownerId,
              name: store.accounts.user(paired.ownerId)?.name ?? "Someone",
            },
          })),
          accessOf: (userId) => accessOf(store, workspaceId, userId),
          nameOf: (userId) => store.accounts.user(userId)?.name ?? null,
          people: () =>
            store.workspaces
              .members(workspaceId)
              .map(({ userId, name }) => ({ userId, name })),
          accessRequests: (listener, message) =>
            answerAccessRequest(team, workspaceId, listener, message),
          runtimeRequests: (listener, message) =>
            answerRuntimeRequest(team, workspaceId, listener, message),
        }),
      )
      .then((host) => {
        store.workspaces.markFolderMade(workspaceId);
        return host;
      });
    hosts.set(workspaceId, opening);
    opening.catch(() => hosts.delete(workspaceId));
    return opening;
  };
  const team: Team = {
    store,
    dataFolder,
    secret: await readOrCreateSecret(join(dataFolder, "secret")),
    connections: () => connections,
    limits: {
      signIn: new RateLimit(10, 60_000),
      setup: new RateLimit(10, 60_000),
      accept: new RateLimit(10, 60_000),
      pairing: new RateLimit(30, 60_000),
      hooks: new RateLimit(20, 60_000),
    },
    clientAddresses,
    pairings: new Pairings(options.now ?? Date.now),
    moves: await Moves.open(dataFolder, options.now ?? Date.now),
    runtimeLinks: runtimeLinks(store, open, (id) => {
      for (const connection of connections)
        if (connection.person.paired?.id === id)
          connection.close(accessEnded, "This computer was removed");
    }),
    open,
    makeWorkspace: async (name, ownerId) => {
      const workspace = (() => {
        try {
          return store.workspaces.create(name, ownerId);
        } catch (error) {
          if (!(error instanceof WorkspaceNameTaken)) throw error;
          throw new ApiRefusal("conflict", error.message);
        }
      })();
      await makeWorkspaceFolder(
        store,
        dataFolder,
        workspace.id,
        teamspaceWelcomePage,
      );
      return workspace;
    },
    ownerSetUp: async (owner) => {
      const own = store.workspaces
        .of(owner.id)
        .find((workspace) => workspace.private);
      if (own !== undefined) {
        await makeWorkspaceFolder(
          store,
          dataFolder,
          own.id,
          privateWelcomePage,
        );
      }
      options.onOwnerSetUp?.({ name: owner.name, email: owner.email });
    },
  };
  const setupCode = store.accounts.needsSetup()
    ? (options.setupCode ?? newSetupCode())
    : null;
  if (setupCode !== null) store.accounts.setSetupCode(setupCode);
  const webAppFolder = resolve(options.webAppFolder);
  const pausedCopy: PausedCopy = async (workspaceId, copy) => {
    const host = await open(workspaceId);
    await host.state.pause.hold(() => copy(host.folder));
  };
  const answerUpdate = updateRoutes(
    options.updates ?? null,
    join(dataFolder, "update-backups"),
    (into) => copyTeamTo(dataFolder, into, store, pausedCopy),
  );

  const answer = async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> => {
    const { pathname } = new URL(request.url ?? "/", "http://localhost");
    if (pathname.startsWith("/hooks/")) {
      await answerWebhook(request, response, pathname, {
        open: async (workspaceId) =>
          store.workspaces.get(workspaceId) === null
            ? null
            : team.open(workspaceId),
        failures: team.limits.hooks,
        client: clientAddress(request, clientAddresses),
      });
      return;
    }
    if (pathname === "/api/plugins" || pathname.startsWith("/api/plugins/")) {
      const visitor = visitorOf(team, request);
      if (visitor?.session.kind !== "user")
        throw new ApiRefusal("not-found", "No such plugin");
      await answerPlugins(
        plugins,
        request,
        response,
        pathname,
        visitor.person.userId,
        connections,
        open,
        store,
      );
      return;
    }
    if (pathname === updatePath) {
      await answerUpdate(team, request, response);
      return;
    }
    if (pathname === rulesPath) {
      await answerRules(team, request, response);
      return;
    }
    if (pathname.startsWith("/api/move/")) {
      sendJson(response, await answerMove(team, request, pathname));
      return;
    }
    if (pathname.startsWith("/api/")) {
      await answerAccountRequest(team, request, response, pathname);
      return;
    }
    const now = (options.now ?? Date.now)();
    if (pathname.startsWith("/apps/")) {
      const grant = appGrant(team.secret, now, pathname);
      if (!grant || store.workspaces.get(grant.workspaceId) === null)
        throw new ApiRefusal("not-found", "No such file");
      const host = await team.open(grant.workspaceId);
      await respondWithWorkspaceFile(
        host.folder,
        request,
        response,
        grant.prefix,
        (path) =>
          inAppScope(grant.app, path) &&
          host.access.roleAt(grant.userId, grant.app) !== null &&
          host.access.roleAt(grant.userId, path) !== null,
        true,
      );
      return;
    }
    if (!pathname.startsWith("/files/")) {
      await respondWithWebApp(webAppFolder, request, response);
      return;
    }
    const workspaceId = pathname.split("/")[2] ?? "";
    const paired = pairedRuntimeOf(store, request);
    if (paired === null && bearerOf(request) !== null) {
      throw new ApiRefusal("signed-out", "This computer was removed");
    }
    const userId =
      paired === null
        ? (visitorOf(team, request)?.person.userId ?? null)
        : paired.workspaceId === workspaceId
          ? paired.ownerId
          : null;
    const host =
      userId === null || store.workspaces.get(workspaceId) === null
        ? null
        : await team.open(workspaceId);
    if (userId === null || host === null) {
      throw new ApiRefusal("not-found", "No such file");
    }
    const mirror =
      paired === null
        ? null
        : host.computers.mirrorOf(paired.id, mirrorHeaderOf(request));
    if (paired !== null && mirror === null) {
      throw new ApiRefusal("not-found", "No such file");
    }
    if (mirror !== null && request.method === "PUT") {
      const written = await host.computers.upload(
        mirror,
        request,
        pathname.split("/").slice(3),
      );
      response.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      response.end(written);
      return;
    }
    if (paired === null && request.method === "POST") {
      const prefix = `/files/${workspaceId}/`;
      await answerAddedFile(host, userId, request, response, prefix);
      return;
    }
    const reader = mirror?.ownerId ?? userId;
    const url = new URL(request.url ?? "/", "http://localhost");
    const app = requestedPath(pathname, `/files/${workspaceId}/`);
    if (
      app &&
      /\.html?$/i.test(app) &&
      url.searchParams.has("embed") &&
      host.access.roleAt(reader, app) !== null &&
      (request.method === "GET" || request.method === "HEAD")
    ) {
      response
        .writeHead(307, {
          Location: appAddress(
            team.secret,
            now,
            workspaceId,
            reader,
            app,
            url.search,
          ),
          "Cache-Control": "no-store",
        })
        .end();
      return;
    }
    await respondWithWorkspaceFile(
      host.folder,
      request,
      response,
      `/files/${workspaceId}/`,
      (path) => host.access.roleAt(reader, path) !== null,
    );
  };
  const server = createServer((request, response) => {
    answer(request, response).catch((error: unknown) => {
      if (response.headersSent) {
        response.end();
        return;
      }
      if (error instanceof ApiRefusal) {
        sendRefusal(response, error);
        return;
      }
      console.error(error);
      sendRefusal(response, new ApiRefusal("bad-request", "That did not work"));
    });
  });
  const sockets = acceptSockets(
    server,
    {
      identify: (request) => {
        if (!request.headers.authorization?.startsWith("Bearer "))
          return visitorOf(team, request)?.person ?? null;
        const paired = pairedRuntimeOf(store, request);
        if (!paired) return null;
        const owner = store.accounts.user(paired.ownerId);
        const chats = request.headers[chatsHeader] === "1";
        const allowed = (): boolean =>
          !chats || store.rules.current().remoteAgents;
        if (!owner || !allowed()) return null;
        return {
          userId: paired.ownerId,
          name: owner.name,
          session: "",
          paired: {
            id: paired.id,
            workspaceId: paired.workspaceId,
            chats,
            live: () =>
              allowed() && pairedRuntimeOf(store, request)?.id === paired.id,
          },
        };
      },
      signedIn: (person) =>
        person.paired?.live() ?? store.accounts.sessionLive(person.session),
      workspacesOf: (person) => workspacesOf(store, person),
      open: async (person, workspaceId) =>
        workspacesOf(store, person).some((item) => item.id === workspaceId)
          ? team.open(workspaceId)
          : null,
    },
    new Map([["/runtime", team.runtimeLinks.upgrade]]),
  );
  connections = sockets.connections;
  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(options.port, options.host, done);
  });
  for (const workspaceId of await workspacesWithJobs(store, dataFolder)) {
    await open(workspaceId).catch((error: unknown) => {
      console.error(`Could not open ${workspaceId} to run its jobs`, error);
    });
  }
  const stopBackups = await answerBackups(dataFolder, (target) =>
    backUpTeam(dataFolder, target, store, pausedCopy),
  );
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const url = `http://${options.host}:${String(port)}`;
  const linkOrigin =
    publicOrigin ??
    (["0.0.0.0", "::"].includes(options.host)
      ? `http://localhost:${String(port)}`
      : url);
  const setupLink =
    setupCode === null ? null : `${linkOrigin}/setup#${setupCode}`;
  return {
    url,
    link: setupLink ?? url,
    setupLink,
    store,
    workspace: team.open,
    close: async () => {
      await stopBackups();
      for (const socket of sockets.sockets.clients) socket.terminate();
      sockets.sockets.close();
      team.runtimeLinks.close();
      await new Promise<void>((done) => {
        server.close(() => {
          done();
        });
        server.closeAllConnections();
      });
      const opened = await Promise.allSettled(hosts.values());
      for (const result of opened) {
        if (result.status === "fulfilled") await result.value.close();
      }
      store.close();
      await releaseLock();
    },
  };
}
