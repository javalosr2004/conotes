import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import { ignoreFileNames, stateFolderName } from "@conotes/core";
import { apiErrorSchema, movedWorkspaceSchema } from "@conotes/protocol";
import type { MovedWorkspace } from "@conotes/protocol";
import { filesUnder, loadIgnored } from "@conotes/runtime";

const uploadsAtOnce = 6;
const finishTries = 10;
const staysHere = new Set(["lock", "tmp", "key", "scratch", "inbox"]);

export interface MoveTarget {
  server: string;
  token: string;
}

async function filesToCopy(folder: string): Promise<string[]> {
  const shown = await filesUnder(folder, "", await loadIgnored(folder));
  const state = await filesUnder(join(folder, stateFolderName), "", (path) =>
    staysHere.has(path),
  );
  const rules: string[] = [];
  for (const name of ignoreFileNames) {
    const info = await stat(join(folder, name)).catch(() => null);
    if (info?.isFile() === true) rules.push(name);
  }
  return [
    ...shown,
    ...rules,
    ...state.map((path) => `${stateFolderName}/${path}`),
  ];
}

async function checked(response: Response, what: string): Promise<Response> {
  if (response.ok) return response;
  const refusal = apiErrorSchema.safeParse(
    await response.json().catch(() => null),
  );
  throw new Error(
    refusal.success
      ? `${what}: ${refusal.data.message}`
      : `${what}: the server answered ${String(response.status)}`,
  );
}

export async function uploadWorkspace(
  folder: string,
  to: MoveTarget,
  copied: (count: number, of: number) => void,
  signal: AbortSignal,
): Promise<void> {
  const files = await filesToCopy(folder);
  const waiting = files.values();
  let count = 0;
  copied(count, files.length);
  const failed = new AbortController();
  const stop = AbortSignal.any([signal, failed.signal]);
  const upload = async (): Promise<void> => {
    for (const path of waiting) {
      const parts = path.split("/").map((part) => encodeURIComponent(part));
      const response = await fetch(
        `${to.server}/api/move/files/${parts.join("/")}`,
        {
          method: "PUT",
          headers: { Authorization: `Bearer ${to.token}` },
          body: Readable.toWeb(createReadStream(join(folder, path))),
          duplex: "half",
          signal: stop,
        },
      );
      await (await checked(response, path)).arrayBuffer();
      count += 1;
      copied(count, files.length);
    }
  };
  try {
    await Promise.all(Array.from({ length: uploadsAtOnce }, upload));
  } catch (error) {
    failed.abort();
    throw error;
  }
}

async function askToFinish(
  to: MoveTarget,
  connect: boolean,
): Promise<MovedWorkspace | null> {
  const response = await fetch(`${to.server}/api/move/finish`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${to.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ connect }),
  }).catch(() => null);
  if (response === null || response.status >= 500) return null;
  const answer = await checked(response, "Finishing the move");
  return movedWorkspaceSchema.parse(await answer.json());
}

export async function finishMove(
  to: MoveTarget,
  connect: boolean,
  retryMs: number,
): Promise<MovedWorkspace> {
  for (let tries = 0; tries < finishTries; tries += 1) {
    if (tries > 0) await sleep(retryMs);
    const moved = await askToFinish(to, connect);
    if (moved !== null) return moved;
  }
  throw new Error(
    "The server stopped answering as the move finished. Look for the workspace there before you try again",
  );
}
