import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after } from "node:test";
import type { RuntimeToServerMessage } from "@conotes/protocol";
import type { WorkspaceHost } from "../workspace/workspaceHost";

export async function makeWorkspace(
  files: Record<string, string>,
): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "conotes-server-"));
  after(() => rm(folder, { recursive: true, force: true }));
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(folder, path)), { recursive: true });
    await writeFile(join(folder, path), text);
  }
  return folder;
}

export function readText(folder: string, path: string): Promise<string> {
  return readFile(join(folder, path), "utf8");
}

export async function eventually<T>(
  check: () =>
    Promise<T | null | undefined | false> | T | null | undefined | false,
  timeoutMs = 3000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: unknown = null;
  for (;;) {
    try {
      const value = await check();
      if (value !== null && value !== undefined && value !== false)
        return value;
    } catch (error) {
      last = error;
    }
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting: ${String(last)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

export function reportFile(
  host: WorkspaceHost,
  message: RuntimeToServerMessage,
): Promise<void> {
  return host
    .attachRuntime({ userId: "local", name: "You" }, { send: () => undefined })
    .receive(message);
}
