import { connectionsFileSchema } from "@conotes/protocol";
import type { ConnectionsFile, JoinedServer } from "@conotes/protocol";
import { conotesHome, forgetConnection, readOwnerOnly } from "@conotes/runtime";
import type { CatalogAgent, PlacesStore, ToolBridge } from "@conotes/runtime";
import { ApiRefusal } from "@conotes/server";
import { join } from "node:path";
import { connect } from "../connect";
import type { ConnectedRuntime } from "../connect";

export interface JoinOptions {
  home: string;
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

  constructor(private readonly options: JoinOptions) {}

  async start(): Promise<void> {
    for (const server of Object.keys(await this.connections())) {
      void this.connect(server, false);
    }
  }

  async mirroring(workspaceId: string): Promise<string | null> {
    const found = Object.entries(await this.connections()).find(
      ([, connection]) => connection.workspaceId === workspaceId,
    );
    return found?.[0] ?? null;
  }

  private async connections(): Promise<ConnectionsFile> {
    return (
      (await readOwnerOnly(
        join(conotesHome(this.options.home), "connections.json"),
        connectionsFileSchema,
      )) ?? {}
    );
  }

  view(): JoinedServer[] {
    return [...this.servers].flatMap(([server, joining]): JoinedServer[] => {
      switch (joining.state) {
        case "connecting":
          return [];
        case "approving":
          return [{ state: "approving", server, ...joining.prompt }];
        case "failed":
          return [{ state: "failed", server, message: joining.message }];
        case "joined": {
          const { connection } = joining.computer;
          return [
            {
              state: "joined",
              server,
              runtimeId: connection.runtimeId,
              workspaceId: connection.workspaceId,
              workspaceName: connection.workspaceName,
              owner: connection.owner,
              online: joining.computer.online(),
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

  async leave(address: string): Promise<void> {
    const server = new URL(address).origin;
    const joining = this.servers.get(server);
    this.servers.delete(server);
    if (joining?.state === "joined") await joining.computer.close();
    if (joining?.state === "approving" || joining?.state === "connecting") {
      joining.stop.abort();
    }
    await forgetConnection(this.options.home, server);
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
