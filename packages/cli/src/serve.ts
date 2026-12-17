import { stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Runtime } from "@conotes/runtime";
import { startTeamServer } from "@conotes/server";
import type { RunningTeamServer, TeamServerOptions } from "@conotes/server";
import { startLocalApp } from "./home/localApp";
import type { LocalApp, LocalAppOptions } from "./home/localApp";
import { launchCommand } from "./start/launchCommand";

const builtWebApp = fileURLToPath(new URL("../dist/web", import.meta.url));

async function requireWebApp(webAppFolder: string): Promise<string> {
  const index = await stat(join(webAppFolder, "index.html")).catch(() => null);
  if (!index?.isFile()) {
    throw new Error("The web app is not built. Run: pnpm build");
  }
  return webAppFolder;
}

export async function serveTeam(
  options: Omit<TeamServerOptions, "webAppFolder"> & { webAppFolder?: string },
): Promise<RunningTeamServer> {
  const webAppFolder = await requireWebApp(options.webAppFolder ?? builtWebApp);
  return startTeamServer({ ...options, webAppFolder });
}

export type HomeOptions = Omit<
  LocalAppOptions,
  "webAppFolder" | "here" | "command"
> & {
  webAppFolder?: string;
  here?: string;
  command?: LocalAppOptions["command"];
};

export function serveHome(options: HomeOptions): Promise<LocalApp> {
  return startLocalApp({
    ...options,
    here: options.here ?? process.cwd(),
    command: options.command ?? launchCommand(),
    webAppFolder: options.webAppFolder ?? builtWebApp,
    requireWebApp,
  });
}

export async function serve(
  options: HomeOptions & { folder: string },
): Promise<LocalApp & { runtime: Runtime }> {
  if (!(await stat(options.folder).catch(() => null))?.isDirectory()) {
    throw new Error(`${options.folder} is not a folder`);
  }
  const app = await serveHome(options);
  const workspaceId = app.start.split("/")[2] ?? "";
  const runtime = await app.runtimeOf(workspaceId);
  if (runtime === null) {
    await app.close();
    throw new Error(`Could not open ${options.folder}`);
  }
  return { ...app, runtime };
}
