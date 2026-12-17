import { stat } from "node:fs/promises";
import type { Stats } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  runtimeToServerMessageSchema,
  serverToRuntimeMessageSchema,
} from "@conotes/protocol";
import { Runtime } from "@conotes/runtime";
import type { CatalogAgent, ToolBridge } from "@conotes/runtime";
import type { ServerToRuntimeMessage } from "@conotes/protocol";
import {
  WorkspaceHost,
  localPerson,
  readOrCreateKey,
  startServer,
  startTeamServer,
} from "@conotes/server";
import type {
  HostOptions,
  RunningServer,
  RunningTeamServer,
  TeamServerOptions,
} from "@conotes/server";

const builtWebApp = fileURLToPath(new URL("../../web/dist", import.meta.url));

async function statOrNull(path: string): Promise<Stats | null> {
  try {
    return await stat(path);
  } catch {
    return null;
  }
}

async function requireWebApp(webAppFolder: string): Promise<void> {
  if (!(await statOrNull(join(webAppFolder, "index.html")))?.isFile()) {
    throw new Error(
      "The web app is not built. Run: pnpm --filter @conotes/web build",
    );
  }
}

export async function serveTeam(
  options: Omit<TeamServerOptions, "webAppFolder"> & { webAppFolder?: string },
): Promise<RunningTeamServer> {
  const webAppFolder = options.webAppFolder ?? builtWebApp;
  await requireWebApp(webAppFolder);
  return startTeamServer({ ...options, webAppFolder });
}

export async function serve(options: {
  folder: string;
  port: number;
  webAppFolder?: string;
  hostOptions?: HostOptions;
  home: string;
  toolBridge: ToolBridge;
  catalog?: readonly CatalogAgent[];
}): Promise<RunningServer & { runtime: Runtime }> {
  const webAppFolder = options.webAppFolder ?? builtWebApp;
  if (!(await statOrNull(options.folder))?.isDirectory()) {
    throw new Error(`${options.folder} is not a folder`);
  }
  const host = await WorkspaceHost.open(options.folder, options.hostOptions);
  try {
    await requireWebApp(webAppFolder);
    const early: ServerToRuntimeMessage[] = [];
    let runtime: Runtime | null = null;
    const link = host.attachRuntime(localPerson, {
      send: (message) => {
        const checked = serverToRuntimeMessageSchema.parse(message);
        if (runtime === null) early.push(checked);
        else runtime.receive(checked);
      },
      drained: () => Promise.resolve(),
    });
    runtime = await Runtime.start({
      folder: options.folder,
      home: options.home,
      toolBridge: options.toolBridge,
      send: (message) => {
        link
          .receive(runtimeToServerMessageSchema.parse(message))
          .catch((error: unknown) => {
            console.error("Could not handle a runtime message", error);
          });
      },
      ...(options.catalog === undefined ? {} : { catalog: options.catalog }),
    });
    for (const message of early.splice(0)) runtime.receive(message);
    const started = runtime;
    const server = await startServer({
      webAppFolder,
      host: "127.0.0.1",
      port: options.port,
      workspaces: [host],
      key: await readOrCreateKey(host.state),
    });
    return {
      ...server,
      runtime: started,
      close: async () => {
        await server.close();
        await started.close();
        await link.detach();
        await host.close();
      },
    };
  } catch (error) {
    await host.close();
    throw error;
  }
}
