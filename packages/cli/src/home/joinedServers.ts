import type { Plugins } from "@conotes/server";
import type {
  Connection,
  JoinedServer,
  JoinRequest,
  ServerModeRequest,
  ServerSettingsRequest,
} from "@conotes/protocol";
import { serverOriginOf } from "@conotes/protocol";
import { loadConnections, pairSeveral, serverOrigin } from "@conotes/runtime";
import type {
  CatalogAgent,
  ComputerSettings,
  PlacesStore,
  ToolBridge,
} from "@conotes/runtime";
import { ApiRefusal } from "@conotes/server";
import { connect } from "../connect";
import type { ConnectedRuntime } from "../connect";
import type { LocalWorkspace } from "./localWorkspace";
import { leaveServer, saveJoined } from "./leaveAndReturn";

export interface JoinOptions {
  home: string;
  computer: ComputerSettings;
  mirrorRoot: string;
  toolBridge: ToolBridge;
  catalog?: readonly CatalogAgent[] | undefined;
  pollMs?: number | undefined;
  openBrowser: (url: string) => void;
  places: PlacesStore;
  plugins: Plugins;
  localOnly: boolean;
  changed: () => void;
}

type Joining =
  | { state: "connecting"; stop: AbortController }
  | {
      state: "approving";
      stop: AbortController;
      prompt: { link: string; code: string; expiresAt: string };
    }
  | { state: "joined"; computer: ConnectedRuntime }
  | { state: "failed"; message: string };

type Mode = JoinRequest["mode"];

function hostTyped(typed: string): string | null {
  const origin = serverOriginOf(typed);
  return origin === null ? null : new URL(origin).host;
}

function messageOf(error: unknown): string {
  return error instanceof Error && error.message !== ""
    ? error.message
    : "Could not join that server";
}

export class JoinedServers {
  private readonly servers = new Map<string, Joining>();
  private localApp: string | undefined;
  private joining: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(private readonly options: JoinOptions) {}

  async start(localApp: string): Promise<void> {
    this.localApp = localApp;
    const servers = Object.keys(await loadConnections(this.options.home));
    await Promise.all(servers.map((server) => this.connect(server)));
  }

  local(): (LocalWorkspace & {
    connection: Connection;
    signal: AbortSignal;
    chats: boolean;
  })[] {
    return [...this.servers.values()].flatMap((item) =>
      item.state === "joined" && item.computer.local
        ? [
            {
              ...item.computer.local,
              connection: item.computer.connection,
              chats: item.computer.mode === "remote",
            },
          ]
        : [],
    );
  }

  view(): JoinedServer[] {
    return [...this.servers].flatMap(([address, joining]): JoinedServer[] => {
      const server = serverOrigin(address);
      switch (joining.state) {
        case "connecting":
          return [];
        case "approving":
          return [{ state: "approving", address, server, ...joining.prompt }];
        case "failed":
          return [
            { state: "failed", address, server, message: joining.message },
          ];
        case "joined": {
          const { connection } = joining.computer;
          return [
            {
              state: "joined",
              address,
              server,
              runtimeId: connection.runtimeId,
              workspaceId: connection.workspaceId,
              workspaceName: connection.workspaceName,
              owner: connection.owner,
              online: joining.computer.online(),
              ...(joining.computer.mode === "local"
                ? { local: true as const }
                : {}),
              ...(joining.computer.online() &&
              joining.computer.remoteRule() === "unknown"
                ? { outdated: true as const }
                : { here: true as const }),
              ...(this.options.localOnly
                ? { remoteOff: "computer" as const }
                : joining.computer.remoteRule() === "off"
                  ? { remoteOff: "server" as const }
                  : {}),
              ...(this.modeOf(address) === undefined
                ? { undecided: true as const }
                : {}),
              settings: this.options.computer.allowedFor(address),
            },
          ];
        }
      }
    });
  }

  private modeOf(address: string): Mode | undefined {
    return this.options.computer.current.servers[address]?.mode;
  }

  private refuseRemote(mode: Mode): void {
    if (mode === "remote" && this.options.localOnly) {
      throw new ApiRefusal(
        "forbidden",
        "Your company keeps agents on this computer",
      );
    }
  }

  async join({ server: address, mode }: JoinRequest): Promise<void> {
    this.refuseRemote(mode);
    const server = serverOrigin(address);
    const asking = `${server}/pair`;
    const known = this.servers.get(asking);
    if (known !== undefined && known.state !== "failed") {
      throw new ApiRefusal("conflict", "You are already joining that server");
    }
    const stop = new AbortController();
    this.servers.set(asking, { state: "connecting", stop });
    await new Promise<void>((asked) => {
      this.ask(server, mode, asking, stop, asked)
        .catch((error: unknown) => {
          if (stop.signal.aborted) return;
          const message = messageOf(error);
          this.servers.set(asking, { state: "failed", message });
        })
        .finally(asked);
    });
  }

  joinPaired(connections: readonly Connection[], mode: Mode): Promise<void> {
    const joined = this.joining.then(() => this.joinNext(connections, mode));
    this.joining = joined.catch(() => undefined);
    return joined;
  }

  private async ask(
    server: string,
    mode: Mode,
    asking: string,
    stop: AbortController,
    asked: () => void,
  ): Promise<void> {
    const broken = await this.failedIn(server, true);
    if (broken.length > 0) {
      this.servers.delete(asking);
      await Promise.all(broken.map((joined) => this.connect(joined)));
      return;
    }
    const { home, computer, openBrowser, pollMs } = this.options;
    const here = Object.values(await loadConnections(home)).filter(
      (connection) => serverOrigin(connection.server) === server,
    );
    const connections = await pairSeveral(
      home,
      server,
      computer.current.name,
      here.map((connection) => connection.workspaceId),
      (prompt) => {
        if (stop.signal.aborted) return;
        this.servers.set(asking, { state: "approving", stop, prompt });
        asked();
        openBrowser(prompt.link);
      },
      pollMs,
      stop.signal,
    );
    if (stop.signal.aborted) return;
    this.servers.set(asking, { state: "connecting", stop });
    await this.joinPaired(connections, mode);
    this.servers.delete(asking);
    for (const joined of await this.failedIn(server, false)) {
      this.servers.delete(joined);
    }
  }

  private async failedIn(server: string, saved: boolean): Promise<string[]> {
    const connections = await loadConnections(this.options.home);
    return [...this.servers]
      .filter(
        ([address, { state }]) =>
          state === "failed" &&
          serverOrigin(address) === server &&
          address in connections === saved,
      )
      .map(([address]) => address);
  }

  private async joinNext(
    connections: readonly Connection[],
    mode: Mode,
  ): Promise<void> {
    const addresses: string[] = [];
    for (const connection of connections) {
      const server = serverOrigin(connection.server);
      const address =
        server in (await loadConnections(this.options.home))
          ? `${server}/w/${connection.workspaceId}`
          : server;
      await saveJoined(this.options.home, connection, address);
      await this.options.computer.setMode(address, mode);
      addresses.push(address);
    }
    for (const address of addresses) await this.connect(address);
  }

  async configure(request: ServerSettingsRequest): Promise<void> {
    if (this.servers.get(request.server)?.state !== "joined") {
      throw new ApiRefusal(
        "not-found",
        "This computer has not joined that server",
      );
    }
    await this.options.computer.changeServer(request.server, request.settings);
  }

  async setMode(request: ServerModeRequest): Promise<void> {
    const { server: address, mode } = request;
    const joined = this.servers.get(address);
    if (joined?.state !== "joined") {
      throw new ApiRefusal(
        "not-found",
        "This computer has not joined that server",
      );
    }
    if (mode === joined.computer.mode) {
      await this.options.computer.setMode(address, mode);
      return;
    }
    this.refuseRemote(mode);
    const { host } = new URL(address);
    if (request.mode === "remote" && joined.computer.remoteRule() === "off") {
      throw new ApiRefusal("forbidden", `${host} does not allow remote use`);
    }
    if (request.mode === "remote" && hostTyped(request.typed) !== host) {
      throw new ApiRefusal("bad-request", `Type ${host} to allow remote use`);
    }
    await this.switchTo(address, joined, mode);
  }

  private async switchTo(
    address: string,
    joined: Extract<Joining, { state: "joined" }>,
    mode: Mode,
  ): Promise<void> {
    const switching: Joining = {
      state: "connecting",
      stop: new AbortController(),
    };
    this.servers.set(address, switching);
    await joined.computer.close();
    if (this.servers.get(address) !== switching) return;
    await this.options.computer.setMode(address, mode);
    await this.connect(address);
  }

  async leave(address: string): Promise<void> {
    const origin = serverOrigin(address);
    const server =
      [address, origin].find((known) => this.servers.has(known)) ??
      `${origin}/pair`;
    const joining = this.servers.get(server);
    this.servers.delete(server);
    if (joining?.state === "joined") await joining.computer.close();
    if (joining?.state === "approving" || joining?.state === "connecting") {
      joining.stop.abort();
    }
    await leaveServer(this.options.home, server);
  }

  async close(): Promise<void> {
    this.closed = true;
    const all = [...this.servers.values()];
    this.servers.clear();
    for (const joining of all) {
      if (joining.state === "joined") await joining.computer.close();
      else if (joining.state !== "failed") joining.stop.abort();
    }
  }

  private async connect(address: string): Promise<void> {
    if (this.closed) return;
    const stop = new AbortController();
    this.servers.set(address, { state: "connecting", stop });
    const { home, mirrorRoot, toolBridge, places, catalog, pollMs } =
      this.options;
    try {
      const computer = await connect({
        server: address,
        home,
        mirrorRoot,
        toolBridge,
        places,
        plugins: this.options.plugins,
        signal: stop.signal,
        ...(this.localApp === undefined ? {} : { localApp: this.localApp }),
        ...(catalog === undefined ? {} : { catalog }),
        ...(pollMs === undefined ? {} : { pollMs }),
        localOnly: this.options.localOnly,
        inLocalApp: true,
        showPairing: () => undefined,
      });
      if (stop.signal.aborted) {
        await computer.close();
        return;
      }
      this.servers.set(address, { state: "joined", computer });
      void computer.ended.then(async (reason) => {
        if (reason === "closed") return;
        if (reason === "remote-off") {
          const now = this.servers.get(address);
          if (now?.state !== "joined" || now.computer !== computer) return;
          await this.switchTo(address, now, "local");
          this.options.changed();
          return;
        }
        await computer.close();
        const now = this.servers.get(address);
        if (now?.state !== "joined" || now.computer !== computer) return;
        this.servers.set(address, {
          state: "failed",
          message: `This computer was removed from ${computer.connection.workspaceName}`,
        });
      });
    } catch (error) {
      if (stop.signal.aborted) return;
      this.servers.set(address, { state: "failed", message: messageOf(error) });
    }
  }
}
