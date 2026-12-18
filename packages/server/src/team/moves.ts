import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import {
  freeWorkspaceName,
  moveFinishRequestSchema,
  workspaceFileSchema,
  workspaceFormatVersion,
  workspacePathSchema,
} from "@conotes/protocol";
import type { MovedWorkspace } from "@conotes/protocol";
import { readTextOrNull } from "../disk/files";
import { ApiRefusal, readJson } from "../http/apiMessages";
import { newToken } from "../store/database";
import type { Store } from "../store/store";
import { statePath } from "../workspace/workspaceFolder";
import { movedStateFile } from "./movedState";
import type { MovedTo } from "./movedState";
import { bearerOf } from "./runtimeSockets";
import { tellPerson } from "./team";
import type { Team } from "./team";
import { workspaceFolder } from "./workspaceFolders";

const idleMs = 60 * 60_000;

export interface Move {
  userId: string;
  workspace: { id: string; name: string };
  computer: { name: string; publicKey: string };
  folder: string;
  usedAt: number;
  uploading: number;
  settled: Promise<MovedWorkspace> | null;
}

export class Moves {
  private readonly byToken = new Map<string, Move>();

  private constructor(
    private readonly root: string,
    private readonly now: () => number,
  ) {}

  static async open(dataFolder: string, now: () => number): Promise<Moves> {
    const root = join(dataFolder, "moving");
    await rm(root, { recursive: true, force: true });
    return new Moves(root, now);
  }

  start(move: Pick<Move, "userId" | "workspace" | "computer">): string {
    for (const [token, other] of [...this.byToken]) {
      const again =
        other.userId === move.userId &&
        other.workspace.id === move.workspace.id;
      if (again || this.idle(other)) this.forget(token, other);
    }
    const token = newToken();
    this.byToken.set(token, {
      ...move,
      folder: join(this.root, randomUUID()),
      usedAt: this.now(),
      uploading: 0,
      settled: null,
    });
    return token;
  }

  of(request: IncomingMessage): Move {
    const move = this.byToken.get(bearerOf(request) ?? "");
    if (move === undefined || this.idle(move)) {
      throw new ApiRefusal("signed-out", "This move ended. Start it again");
    }
    move.usedAt = this.now();
    return move;
  }

  async finish(
    request: IncomingMessage,
    settle: (move: Move) => Promise<MovedWorkspace>,
  ): Promise<MovedWorkspace> {
    const move = this.of(request);
    if (move.settled === null && move.uploading > 0) {
      throw new ApiRefusal("conflict", "Files are still arriving");
    }
    move.settled ??= settle(move).finally(() => discard(move));
    try {
      return await move.settled;
    } catch (error) {
      this.byToken.delete(bearerOf(request) ?? "");
      throw error;
    }
  }

  private idle(move: Move): boolean {
    return move.uploading === 0 && move.usedAt + idleMs <= this.now();
  }

  private forget(token: string, move: Move): void {
    this.byToken.delete(token);
    if (move.settled !== null) return;
    discard(move).catch((error: unknown) => {
      console.error("Could not remove an abandoned move", error);
    });
  }
}

function discard(move: Move): Promise<void> {
  return rm(move.folder, { recursive: true, force: true });
}

export function refuseKnownWorkspace(store: Store, workspaceId: string): void {
  if (store.workspaces.get(workspaceId) !== null) {
    throw new ApiRefusal(
      "conflict",
      "This workspace is already on this server",
    );
  }
}

async function takeFile(
  move: Move,
  request: IncomingMessage,
  parts: readonly string[],
): Promise<void> {
  const path = workspacePathSchema.safeParse(
    parts.map((part) => decodeURIComponent(part)).join("/"),
  );
  if (!path.success) {
    throw new ApiRefusal("bad-request", "That is not a file path");
  }
  if (move.settled !== null) {
    throw new ApiRefusal("conflict", "This move is already finishing");
  }
  const target = join(move.folder, path.data);
  move.uploading += 1;
  try {
    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    await pipeline(request, createWriteStream(target, { mode: 0o600 }));
  } finally {
    move.uploading -= 1;
  }
}

async function formatVersionOf(folder: string): Promise<number> {
  const text = await readTextOrNull(statePath(folder, "workspace.json"));
  if (text === null) return workspaceFormatVersion;
  const parsed = workspaceFileSchema.safeParse(JSON.parse(text));
  if (!parsed.success) {
    throw new ApiRefusal(
      "bad-request",
      "This server runs an older CoNotes than your computer. Update it, then try again",
    );
  }
  return parsed.data.formatVersion;
}

async function adoptState(
  folder: string,
  workspace: { id: string; name: string },
  to: MovedTo,
): Promise<void> {
  const formatVersion = await formatVersionOf(folder);
  const entries = await readdir(statePath(folder), {
    recursive: true,
    withFileTypes: true,
  }).catch(() => []);
  const root = statePath(folder);
  for (const entry of entries) {
    if (entry.isDirectory()) continue;
    const absolute = join(entry.parentPath, entry.name);
    const rule = movedStateFile(absolute.slice(root.length + 1));
    if (rule === "keep") continue;
    const text =
      rule === "drop" ? null : rule(await readFile(absolute, "utf8"), to);
    if (text === null) await rm(absolute);
    else await writeFile(absolute, text);
  }
  await mkdir(root, { recursive: true });
  await writeFile(
    join(root, "workspace.json"),
    `${JSON.stringify({ ...workspace, formatVersion }, null, 2)}\n`,
  );
}

async function settle(
  team: Team,
  move: Move,
  connect: boolean,
): Promise<MovedWorkspace> {
  const { store } = team;
  const { id } = move.workspace;
  const { userId } = move;
  const owner = store.accounts.user(userId);
  if (owner === null) throw new ApiRefusal("signed-out", "Sign in first");
  refuseKnownWorkspace(store, id);
  const name = freeWorkspaceName(move.workspace.name, [
    "Private",
    ...store.workspaces.all().map((workspace) => workspace.name),
  ]);
  const runtimeId = connect ? randomUUID() : null;
  await adoptState(
    move.folder,
    { id, name },
    { userId, name: owner.name, runtimeId },
  );
  const folder = workspaceFolder(team.dataFolder, id);
  await rename(move.folder, folder);
  try {
    store.workspaces.create(name, userId, id);
    const paired =
      runtimeId === null
        ? null
        : store.runtimes.pair({
            id: runtimeId,
            ownerId: userId,
            workspaceId: id,
            ...move.computer,
          });
    if (paired === "not-member") throw new Error("The owner is not a member");
    await team.open(id);
    tellPerson(team, userId);
    return {
      workspaceId: id,
      workspaceName: name,
      computer:
        paired === null
          ? null
          : {
              runtimeId: paired.runtime.id,
              token: paired.token,
              workspaceId: id,
              workspaceName: name,
              owner: owner.name,
            },
    };
  } catch (error) {
    store.workspaces.remove(id);
    await rm(folder, { recursive: true, force: true });
    throw error;
  }
}

export async function answerMove(
  team: Team,
  request: IncomingMessage,
  pathname: string,
): Promise<object> {
  const { moves } = team;
  const files = "/api/move/files/";
  if (request.method === "PUT" && pathname.startsWith(files)) {
    const parts = pathname.slice(files.length).split("/");
    await takeFile(moves.of(request), request, parts);
    return {};
  }
  if (request.method === "POST" && pathname === "/api/move/finish") {
    const { connect } = await readJson(request, moveFinishRequestSchema);
    return moves.finish(request, (move) => settle(team, move, connect));
  }
  throw new ApiRefusal("not-found", "No such request");
}
