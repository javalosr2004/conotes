import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { ignoreFileNames, stateFolderName } from "@conotes/core";
import { apiErrorSchema, movedWorkspaceSchema } from "@conotes/protocol";
import type { MovedWorkspace } from "@conotes/protocol";
import { filesUnder, loadIgnored } from "@conotes/runtime";

const uploadsAtOnce = 6;
const staysHere = new Set(["lock", "tmp", "key", "scratch", "inbox"]);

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

export async function copyWorkspace(
  folder: string,
  to: { server: string; token: string; connect: boolean },
  copied: (count: number, of: number) => void,
  signal: AbortSignal,
): Promise<MovedWorkspace> {
  const headers = { Authorization: `Bearer ${to.token}` };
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
          headers,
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
  const response = await fetch(`${to.server}/api/move/finish`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ connect: to.connect }),
    signal,
  });
  return movedWorkspaceSchema.parse(
    await (await checked(response, "Finishing the move")).json(),
  );
}
