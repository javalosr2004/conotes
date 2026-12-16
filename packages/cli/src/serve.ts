import { stat } from "node:fs/promises";
import type { Stats } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  runtimeToServerMessageSchema,
  serverToRuntimeMessageSchema,
} from "@conotes/protocol";
import { watchFolder } from "@conotes/runtime";
import {
  WorkspaceHost,
  readOrCreateKey,
  startServer,
  statePath,
} from "@conotes/server";
import type { HostOptions, RunningServer } from "@conotes/server";

const builtWebApp = fileURLToPath(new URL("../../web/dist", import.meta.url));

async function statOrNull(path: string): Promise<Stats | null> {
  try {
    return await stat(path);
  } catch {
    return null;
  }
}

export async function serve(options: {
  folder: string;
  port: number;
  webAppFolder?: string;
  hostOptions?: HostOptions;
}): Promise<RunningServer> {
  const webAppFolder = options.webAppFolder ?? builtWebApp;
  if (!(await statOrNull(options.folder))?.isDirectory()) {
    throw new Error(`${options.folder} is not a folder`);
  }
  const host = await WorkspaceHost.open(options.folder, options.hostOptions);
  try {
    if (!(await statOrNull(join(webAppFolder, "index.html")))?.isFile()) {
      throw new Error(
        "The web app is not built. Run: pnpm --filter @conotes/web build",
      );
    }
    const watcher = await watchFolder(options.folder, (message) => {
      host
        .receive(runtimeToServerMessageSchema.parse(message))
        .catch((error: unknown) => {
          console.error("Could not take in a file change", error);
        });
    });
    const detach = host.attachRuntime({
      send: (message) => {
        watcher.serverWrote(serverToRuntimeMessageSchema.parse(message));
      },
    });
    const server = await startServer({
      webAppFolder,
      host: "127.0.0.1",
      port: options.port,
      workspaces: [host],
      key: await readOrCreateKey(statePath(options.folder, "key")),
    });
    return {
      ...server,
      close: async () => {
        await server.close();
        watcher.close();
        detach();
        await host.close();
      },
    };
  } catch (error) {
    await host.close();
    throw error;
  }
}
