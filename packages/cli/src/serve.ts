import { stat } from "node:fs/promises";
import type { Stats } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { serveWebApp } from "@conotes/server";
import type { RunningServer } from "@conotes/server";

const webAppFolder = fileURLToPath(new URL("../../web/dist", import.meta.url));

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
}): Promise<RunningServer> {
  if (!(await statOrNull(options.folder))?.isDirectory()) {
    throw new Error(`${options.folder} is not a folder`);
  }
  if (!(await statOrNull(join(webAppFolder, "index.html")))?.isFile()) {
    throw new Error(
      "The web app is not built. Run: pnpm --filter @conotes/web build",
    );
  }
  return serveWebApp({ webAppFolder, host: "127.0.0.1", port: options.port });
}
