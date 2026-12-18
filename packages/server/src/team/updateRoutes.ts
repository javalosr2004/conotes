import type { IncomingMessage, ServerResponse } from "node:http";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { isNewerRelease, updateRequestSchema } from "@conotes/protocol";
import type { ServerUpdate } from "@conotes/protocol";
import { ApiRefusal, readJson, sendJson } from "../http/apiMessages";
import { signedInUser } from "./accountRoutes";
import type { Team } from "./team";

export interface LatestRelease {
  version: string;
  needsImage: boolean;
  failed: boolean;
}

export interface ServerUpdates {
  running: string;
  latest: (fresh: boolean) => Promise<LatestRelease>;
  install: (version: string) => Promise<void>;
  restart: () => void;
}

export type AnswerUpdate = (
  team: Team,
  request: IncomingMessage,
  response: ServerResponse,
) => Promise<void>;

export const updatePath = "/api/server/update";
const keptBackups = 2;

async function stateOf(
  updates: ServerUpdates,
  fresh: boolean,
): Promise<ServerUpdate> {
  const { running } = updates;
  const latest = await updates.latest(fresh).catch((error: unknown) => {
    console.error("Could not look up the newest CoNotes", error);
    return null;
  });
  if (latest === null) return { state: "unknown", running };
  if (!isNewerRelease(latest.version, running)) {
    return { state: "current", running };
  }
  const state = latest.failed
    ? "failed"
    : latest.needsImage
      ? "needs-image"
      : "available";
  return { state, running, latest: latest.version };
}

async function keepNewestBackups(folder: string): Promise<void> {
  const names = (await readdir(folder))
    .filter((name) => !name.startsWith("."))
    .toSorted();
  for (const name of names.slice(0, -keptBackups)) {
    await rm(join(folder, name), { recursive: true, force: true });
  }
}

function failure(error: unknown): ApiRefusal {
  const message = error instanceof Error ? error.message : String(error);
  return new ApiRefusal("bad-request", message.slice(0, 2000));
}

export function updateRoutes(
  updates: ServerUpdates | null,
  backupsFolder: string,
  backUp: (into: string) => Promise<void>,
): AnswerUpdate {
  let updating = false;
  return async (team, request, response) => {
    const owner = team.store.accounts.isServerOwner(
      signedInUser(team, request),
    );
    if (request.method === "GET") {
      const { searchParams } = new URL(request.url ?? "/", "http://localhost");
      sendJson(
        response,
        owner && updates !== null
          ? await stateOf(updates, searchParams.has("fresh"))
          : null,
      );
      return;
    }
    if (request.method !== "POST" || updates === null) {
      throw new ApiRefusal("not-found", "No such request");
    }
    if (!owner) {
      throw new ApiRefusal(
        "forbidden",
        "Only the server's owner can update it",
      );
    }
    const { version } = await readJson(request, updateRequestSchema);
    if (!isNewerRelease(version, updates.running)) {
      throw new ApiRefusal(
        "conflict",
        `This server already runs CoNotes ${updates.running}`,
      );
    }
    if (updating) {
      throw new ApiRefusal("conflict", "CoNotes is already updating");
    }
    updating = true;
    try {
      const stamp = new Date().toISOString().replaceAll(":", "-");
      await backUp(join(backupsFolder, `${stamp}-before-${version}`));
      await keepNewestBackups(backupsFolder);
      await updates.install(version);
    } catch (error) {
      updating = false;
      throw failure(error);
    }
    response.once("finish", updates.restart);
    sendJson(response, {});
  };
}
