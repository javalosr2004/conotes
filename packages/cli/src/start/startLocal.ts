import { ApiRefusal } from "@conotes/server";
import type { ToolBridge } from "@conotes/runtime";
import { linkFromRunningApp } from "../home/localAddress";
import type { LocalApp } from "../home/localApp";
import { openBrowser } from "../openBrowser";
import { serveHome } from "../serve";
import { opensBrowser, runUntilStopped, shownPath } from "./terminal";

export interface LocalStart {
  folder: string | null;
  port: number;
  home: string;
  open: boolean;
  toolBridge: ToolBridge;
}

export async function showRunning(
  start: Pick<LocalStart, "folder" | "home" | "open">,
  heading: boolean,
): Promise<boolean> {
  const { folder, home } = start;
  const running = await linkFromRunningApp(home, folder);
  if (running === null) return false;
  if (running.refused !== null) console.error(running.refused);
  if (heading) {
    console.log(
      folder === null || running.refused !== null
        ? "CoNotes is already running on this computer"
        : `Opened ${shownPath(folder, home)} in the CoNotes already running on this computer`,
    );
  }
  console.log(`Open ${running.link}`);
  if (opensBrowser(start.open)) {
    const opening = running.refused === null ? folder : null;
    openBrowser(
      (await linkFromRunningApp(home, opening))?.link ?? running.link,
    );
  }
  return true;
}

async function serveFolder(
  start: LocalStart,
): Promise<{ app: LocalApp; served: string | null }> {
  const options = {
    port: start.port,
    home: start.home,
    toolBridge: start.toolBridge,
    openBrowser,
  };
  if (start.folder === null) {
    return { app: await serveHome(options), served: null };
  }
  try {
    return {
      app: await serveHome({ ...options, folder: start.folder }),
      served: start.folder,
    };
  } catch (error) {
    if (!(error instanceof ApiRefusal) || error.code === "conflict") {
      throw error;
    }
    console.error(error.message);
    return { app: await serveHome(options), served: null };
  }
}

export async function startLocal(start: LocalStart): Promise<void> {
  if (await showRunning(start, true)) return;
  const { app, served } = await serveFolder(start);
  console.log(
    served === null
      ? "CoNotes is running"
      : `CoNotes is serving ${shownPath(served, start.home)}`,
  );
  console.log(`Open ${app.openLink()}`);
  if (opensBrowser(start.open)) openBrowser(app.openLink());
  runUntilStopped(app.close);
}
