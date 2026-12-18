import type {
  Connection,
  JoinedServer,
  ServerSettingsRequest,
} from "@conotes/protocol";
import {
  forgetConnection,
  loadConnections,
  saveConnection,
  serverOrigin,
} from "@conotes/runtime";
import type {
  CatalogAgent,
  ComputerSettings,
  PlacesStore,
  ToolBridge,
} from "@conotes/runtime";
import { ApiRefusal } from "@conotes/server";
import { connect } from "../connect";
import type { ConnectedRuntime } from "../connect";

export interface JoinOptions {
  home: string;
  computer: ComputerSettings;
  mirrorRoot: string;
  toolBridge: ToolBridge;
  catalog?: readonly CatalogAgent[] | undefined;
  pollMs?: number | undefined;
  openBrowser: (url: string) => void;
  places: PlacesStore;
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

function messageOf(error: unknown): string {
  return error instanceof Error && error.message !== ""
    ? error.message
    : "Could not join that server";
}

export class JoinedServers {
  private readonly servers = new Map<string, Joining>();
  private localApp: string | undefined;
  private joining: Promise<void> = Promise.resolve();

  constructor(private readonly options: JoinOptions) {}

  async start(localApp: string): Promise<void> {
    this.localApp = localApp;
    for (const server of Object.keys(
      await loadConnections(this.options.home),
    )) {
      void this.connect(server, false);
    }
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
              settings: this.options.computer.allowedFor(address),
            },
          ];
        }
      }
    });
  }

  async join(address: string): Promise<void> {
    const server = new URL(address).origin;
    const known = this.servers.get(server);
    if (known !== undefined && known.state !== "failed") {
      throw new ApiRefusal("conflict", "You already joined that server");
    }
    await this.connect(server, true);
  }

  joinPaired(connection: Connection): Promise<void> {
    const joined = this.joining.then(() => this.joinNext(connection));
    this.joining = joined.catch(() => undefined);
    return joined;
  }

  private async joinNext(connection: Connection): Promise<void> {
    const server = serverOrigin(connection.server);
    const address = this.servers.has(server)
      ? `${server}/w/${connection.workspaceId}`
      : server;
    await saveConnection(this.options.home, connection, address);
    await this.connect(address, false);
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

  async leave(address: string): Promise<void> {
    const server = this.servers.has(address) ? address : serverOrigin(address);
    const joining = this.servers.get(server);
    this.servers.delete(server);
    if (joining?.state === "joined") await joining.computer.close();
    if (joining?.state === "approving" || joining?.state === "connecting") {
      joining.stop.abort();
    }
    await forgetConnection(this.options.home, server);
    if (server in this.options.computer.current.servers) {
      await this.options.computer.change((settings) => ({
        ...settings,
        servers: Object.fromEntries(
          Object.entries(settings.servers).filter(
            ([known]) => known !== server,
          ),
        ),
      }));
    }
  }

  async close(): Promise<void> {
    const all = [...this.servers.values()];
    this.servers.clear();
    for (const joining of all) {
      if (joining.state === "joined") await joining.computer.close();
      else if (joining.state !== "failed") joining.stop.abort();
    }
  }

  private connect(server: string, show: boolean): Promise<void> {
    const stop = new AbortController();
    this.servers.set(server, { state: "connecting", stop });
    let announce = (): void => undefined;
    const announced = new Promise<void>((resolve) => {
      announce = resolve;
    });
    connect({
      server,
      home: this.options.home,
      mirrorRoot: this.options.mirrorRoot,
      toolBridge: this.options.toolBridge,
      places: this.options.places,
      signal: stop.signal,
      ...(this.localApp === undefined ? {} : { localApp: this.localApp }),
      ...(this.options.catalog === undefined
        ? {}
        : { catalog: this.options.catalog }),
      ...(this.options.pollMs === undefined
        ? {}
        : { pollMs: this.options.pollMs }),
      showPairing: (prompt) => {
        if (stop.signal.aborted) return;
        this.servers.set(server, { state: "approving", stop, prompt });
        announce();
        if (show) this.options.openBrowser(prompt.link);
      },
    }).then(
      async (computer) => {
        announce();
        if (stop.signal.aborted) {
          await computer.close();
          return;
        }
        this.servers.set(server, { state: "joined", computer });
        if ((await computer.ended) === "revoked") {
          await computer.close();
          this.servers.set(server, {
            state: "failed",
            message: "This computer was removed from that server",
          });
        }
      },
      (error: unknown) => {
        announce();
        if (stop.signal.aborted) return;
        this.servers.set(server, {
          state: "failed",
          message: messageOf(error),
        });
      },
    );
    return announced;
  }
}
