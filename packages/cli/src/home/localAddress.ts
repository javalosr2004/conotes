import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  apiErrorSchema,
  sessionSchema,
  workspaceRefSchema,
} from "@conotes/protocol";
import { conotesHome } from "@conotes/runtime";
import { readOrCreateBrowserKey } from "./browserKey";

export interface RunningLink {
  link: string;
  refused: string | null;
}

const addressFile = (home: string): string =>
  join(conotesHome(home), "local-app");

export async function rememberAddress(
  home: string,
  url: string,
): Promise<{ forget: () => Promise<void> }> {
  await writeFile(addressFile(home), `${url}\n`, { mode: 0o600 });
  return {
    forget: async () => {
      const current = await readFile(addressFile(home), "utf8").catch(() => "");
      if (current.trim() === url) await rm(addressFile(home), { force: true });
    },
  };
}

async function openInRunningApp(
  ask: (path: string, body: unknown) => Promise<unknown>,
  folder: string,
): Promise<{ workspaceId?: string; refused: string | null }> {
  const answer = await ask("/api/home/open", { folder });
  const opened = workspaceRefSchema.safeParse(answer);
  if (opened.success) {
    return { workspaceId: opened.data.workspaceId, refused: null };
  }
  const refusal = apiErrorSchema.safeParse(answer);
  return {
    refused: refusal.success
      ? refusal.data.message
      : `CoNotes could not open ${folder}`,
  };
}

export interface LocalAppConnection {
  url: string;
  key: string;
}

export async function runningLocalApp(
  home: string,
): Promise<LocalAppConnection | null> {
  const url = (
    await readFile(addressFile(home), "utf8").catch(() => "")
  ).trim();
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) return null;
  const session = await fetch(`${url}/api/session`)
    .then((response) => response.json())
    .catch(() => null);
  if (sessionSchema.safeParse(session).data?.kind !== "local") return null;
  const key = await readOrCreateBrowserKey(home);
  return { url, key };
}

export async function linkFromRunningApp(
  home: string,
  folder: string | null,
): Promise<RunningLink | null> {
  const app = await runningLocalApp(home);
  if (app === null) return null;
  const { url, key } = app;
  const ask = async (path: string, body: unknown): Promise<unknown> => {
    const response = await fetch(`${url}${path}`, {
      method: "POST",
      headers: {
        "X-CoNotes-Key": key,
        Origin: url,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    }).catch(() => null);
    return response?.json().catch(() => null) ?? null;
  };
  if (folder === null) return { link: `${url}/`, refused: null };
  const opened = await openInRunningApp(ask, folder);
  return {
    link: `${url}${opened.workspaceId === undefined ? "/" : `/w/${opened.workspaceId}`}`,
    refused: opened.refused,
  };
}
