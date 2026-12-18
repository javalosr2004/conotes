import type { Connection, MoveRequest, WorkspaceMove } from "@conotes/protocol";
import { askApproval, newKeyPair, PairingRefused } from "@conotes/runtime";
import { ApiRefusal } from "@conotes/server";
import { finishMove, uploadWorkspace } from "./copyWorkspace";

export interface MovingFrom {
  name: string;
  folder: string;
}

export interface MoveOptions {
  computerName: () => string;
  openBrowser: (url: string) => void;
  pollMs: number | undefined;
  close: (folder: string) => Promise<void>;
  reopen: (workspaceId: string) => Promise<void>;
  moved: (workspaceId: string) => Promise<void>;
  changed: () => void;
  joined: (server: string) => boolean;
  join: (connection: Connection) => Promise<void>;
}

interface Moving {
  view: WorkspaceMove;
  stop: AbortController;
}

function messageOf(error: unknown): string {
  if (error instanceof PairingRefused && error.code === "bad-request") {
    return "That server runs an older CoNotes. Update it, then try again";
  }
  return error instanceof Error && error.message !== ""
    ? error.message
    : "Could not move this workspace";
}

export class WorkspaceMoves {
  private readonly moves = new Map<string, Moving>();
  private closed = false;

  constructor(private readonly options: MoveOptions) {}

  view(): WorkspaceMove[] {
    return [...this.moves.values()].map((move) => move.view);
  }

  copying(folder: string): boolean {
    return this.view().some(
      (move) =>
        (move.state === "copying" || move.state === "finishing") &&
        move.folder === folder,
    );
  }

  async start(request: MoveRequest, from: MovingFrom): Promise<void> {
    const { workspaceId, server } = request;
    const known = this.moves.get(workspaceId)?.view.state;
    if (known !== undefined && known !== "failed") {
      throw new ApiRefusal("conflict", "This workspace is already moving");
    }
    const stop = new AbortController();
    const base = { workspaceId, server, ...from };
    const moving: Moving = { view: { state: "starting", ...base }, stop };
    this.moves.set(workspaceId, moving);
    await new Promise<void>((asked) => {
      this.run(moving, base, asked)
        .catch((error: unknown) => {
          moving.view = { state: "failed", ...base, message: messageOf(error) };
          if (!this.closed) return this.options.reopen(workspaceId);
        })
        .catch((error: unknown) => {
          console.error(`Could not open ${from.name} again`, error);
        })
        .finally(() => {
          asked();
          this.options.changed();
        });
    });
  }

  clear(workspaceId: string): void {
    const move = this.moves.get(workspaceId);
    if (move?.view.state === "finishing") {
      throw new ApiRefusal("conflict", "This move is almost done");
    }
    this.moves.delete(workspaceId);
    move?.stop.abort();
    this.options.changed();
  }

  close(): void {
    this.closed = true;
    for (const move of this.moves.values()) move.stop.abort();
  }

  private async run(
    moving: Moving,
    base: MoveRequest & MovingFrom,
    asked: () => void,
  ): Promise<void> {
    const { options } = this;
    const { signal } = moving.stop;
    const keys = newKeyPair();
    const approved = await askApproval(
      base.server,
      {
        name: options.computerName(),
        publicKey: keys.publicKey,
        moving: { id: base.workspaceId, name: base.name },
      },
      ({ link, code }) => {
        if (signal.aborted) return;
        moving.view = { state: "approving", ...base, link, code };
        asked();
        options.openBrowser(link);
      },
      options.pollMs,
      signal,
    );
    if (approved.state !== "moving") {
      throw new Error("The server answered for another request");
    }
    moving.view = { state: "copying", ...base, copied: 0, files: 0 };
    options.changed();
    await options.close(base.folder);
    const to = { server: base.server, token: approved.token };
    await uploadWorkspace(
      base.folder,
      to,
      (copied, files) => {
        moving.view = { state: "copying", ...base, copied, files };
      },
      signal,
    );
    signal.throwIfAborted();
    moving.view = { state: "finishing", ...base };
    const { computer } = await finishMove(
      to,
      !options.joined(base.server),
      options.pollMs ?? 3000,
    );
    await options.moved(base.workspaceId);
    const connected =
      computer !== null &&
      (await options.join({ server: base.server, ...computer, ...keys }).then(
        () => true,
        (error: unknown) => {
          console.error(`Could not connect to ${base.server}`, error);
          return false;
        },
      ));
    moving.view = { state: "moved", ...base, connected };
  }
}
