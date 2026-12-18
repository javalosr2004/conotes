import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { hasStarted, markFailed, markStarted, newestRelease } from "./releases";
import type { Release } from "./releases";

export const restartCode = 75;
export const readyMessage = "ready";

interface Ended {
  code: number;
  ready: boolean;
}

function runUntilExit(child: ChildProcess): Promise<Ended> {
  let ready = false;
  child.on("message", (message) => {
    if (message === readyMessage) ready = true;
  });
  return new Promise((done) => {
    child.once("error", (error) => {
      console.error(error.message);
      done({ code: 1, ready });
    });
    child.once("exit", (code) => {
      done({ code: code ?? 1, ready });
    });
  });
}

export async function supervise(
  releases: string,
  image: Release,
  args: readonly string[],
): Promise<number> {
  const running: { child: ChildProcess | null; stopping: boolean } = {
    child: null,
    stopping: false,
  };
  const stop = (signal: NodeJS.Signals): void => {
    running.stopping = true;
    running.child?.kill(signal);
  };
  const stopped = (): boolean => running.stopping;
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  try {
    for (;;) {
      const release = await newestRelease(releases, image);
      if (stopped()) return 0;
      const child = spawn(process.execPath, [release.app, ...args], {
        stdio: ["inherit", "inherit", "inherit", "ipc"],
      });
      running.child = child;
      const ended = await runUntilExit(child);
      running.child = null;
      if (stopped()) return ended.code;
      const isImage = release.app === image.app;
      if (ended.ready && !isImage) {
        await markStarted(releases, release.version);
      }
      if (ended.code === restartCode) continue;
      if (ended.ready || isImage) return ended.code;
      if (await hasStarted(releases, release.version)) return ended.code;
      await markFailed(releases, release.version);
      console.error(
        `CoNotes ${release.version} did not start, so the previous version starts instead`,
      );
    }
  } finally {
    process.off("SIGTERM", stop);
    process.off("SIGINT", stop);
  }
}
