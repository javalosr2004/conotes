import { randomUUID } from "node:crypto";
import { watch } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { ignoreFileNames, isStatePath } from "@conotes/core";
import type {
  RuntimeToServerMessage,
  ServerToRuntimeMessage,
} from "@conotes/protocol";
import {
  filesUnder,
  knownFile,
  loadIgnored,
  readForSync,
  textFile,
} from "./folderState";
import type { KnownFile, ReadFile } from "./folderState";

export interface FolderWatcher {
  serverWrote: (message: ServerToRuntimeMessage) => void;
  runtimeWrote: (
    path: string,
    content: string,
  ) => { version: number | null; before: string | null };
  settled: () => Promise<void>;
  close: () => void;
}

export type FileReport = Extract<
  RuntimeToServerMessage,
  { type: "file.changed" | "file.moved" | "file.removed" | "state.changed" }
>;

interface Leaving {
  path: string;
  file: KnownFile;
  timer: NodeJS.Timeout;
  gone: Promise<void>;
  finish: () => void;
}

const markerFolder = ".conotes/tmp";
const markerRetryMs = 100;

function isOwnState(path: string): boolean {
  return path.split("/").some((part) => part === ".git" || isStatePath(part));
}

function isWatchedState(path: string): boolean {
  const [top = "", inside] = path.split("/");
  return isStatePath(top) && inside !== undefined && inside !== "tmp";
}

export async function watchFolder(
  folder: string,
  send: (message: FileReport) => void,
  settleMs = 50,
): Promise<FolderWatcher> {
  let ignored = await loadIgnored(folder);
  const known = new Map<string, KnownFile>();
  const pending = new Set<string>();
  const markers = new Map<string, () => void>();
  const graceMs = Math.max(250, settleMs * 5);
  const leaving = new Map<string, Leaving>();
  let listening = false;
  let closed = false;
  let timer: NodeJS.Timeout | null = null;
  let work: Promise<void> = Promise.resolve();

  const changed = (path: string, file: ReadFile): void => {
    const before = known.get(path);
    if (before?.hash === file.hash) return;
    known.set(path, knownFile(path, file, before?.version ?? null));
    if (file.text === null) return;
    const page = before?.page ?? null;
    send({
      v: 1,
      type: "file.changed",
      path,
      baseVersion: before?.version ?? null,
      content: file.text,
      ...(page === null ? {} : { before: page }),
    });
  };

  const movedFrom = async (
    path: string,
    id: string | null,
  ): Promise<{ from: string; file: KnownFile } | null> => {
    if (id === null || known.has(path)) return null;
    const left = leaving.get(id);
    if (left !== undefined) {
      clearTimeout(left.timer);
      leaving.delete(id);
      left.finish();
      return { from: left.path, file: left.file };
    }
    for (const [from, file] of known) {
      if (file.id !== id || from === path) continue;
      if ((await readForSync(folder, from)) !== null) continue;
      known.delete(from);
      return { from, file };
    }
    return null;
  };

  const leave = (path: string, file: KnownFile, id: string): void => {
    let finish = (): void => undefined;
    const gone = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const timer = setTimeout(() => {
      leaving.delete(id);
      send({ v: 1, type: "file.removed", path });
      finish();
    }, graceMs);
    leaving.set(id, { path, file, timer, gone, finish });
  };

  const settle = async (paths: string[]): Promise<void> => {
    if (paths.some((path) => ignoreFileNames.some((name) => name === path))) {
      ignored = await loadIgnored(folder);
    }
    const appeared = new Map<string, ReadFile>();
    const removed = new Set<string>();
    for (const path of paths) {
      const file = await readForSync(folder, path);
      if (file === "folder") {
        for (const inside of await filesUnder(folder, path, ignored)) {
          const read = await readForSync(folder, inside);
          if (read !== null && read !== "folder") appeared.set(inside, read);
        }
      } else if (file !== null && !ignored(path, false)) {
        appeared.set(path, file);
      } else if (file === null) {
        for (const old of known.keys()) {
          if (old === path || old.startsWith(`${path}/`)) removed.add(old);
        }
      }
    }
    for (const path of removed) {
      const before = known.get(path);
      known.delete(path);
      if (before?.id) leave(path, before, before.id);
      else send({ v: 1, type: "file.removed", path });
    }
    for (const [path, file] of appeared) {
      const move = await movedFrom(path, file.id);
      if (move === null) continue;
      known.set(path, move.file);
      send({ v: 1, type: "file.moved", from: move.from, to: path });
    }
    for (const [path, file] of appeared) changed(path, file);
  };

  const flushPending = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    const paths = [...pending];
    pending.clear();
    work = work
      .then(() => settle(paths))
      .catch((error: unknown) => {
        console.error("The folder watcher failed", error);
      });
  };

  const queue = (path: string): void => {
    pending.add(path);
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(flushPending, settleMs);
  };

  const stateChanges = new Set<string>();
  let stateTimer: NodeJS.Timeout | null = null;
  const reportState = (): void => {
    if (stateTimer !== null) clearTimeout(stateTimer);
    stateTimer = null;
    for (const path of stateChanges) {
      send({ v: 1, type: "state.changed", path });
    }
    stateChanges.clear();
  };
  const queueState = (path: string): void => {
    stateChanges.add(path);
    stateTimer ??= setTimeout(reportState, settleMs);
  };

  await mkdir(join(folder, markerFolder), { recursive: true });
  const watcher = watch(folder, { recursive: true }, (_event, name) => {
    if (name === null) return;
    const path = name.split("\\").join("/");
    const marker = markers.get(path);
    if (marker !== undefined) {
      markers.delete(path);
      marker();
      return;
    }
    if (!listening) return;
    if (isWatchedState(path)) queueState(path);
    else if (!isOwnState(path)) queue(path);
  });

  const markerSeen = async (onSeen: () => void = () => undefined) => {
    const path = `${markerFolder}/watch-${randomUUID()}`;
    const seen = new Promise<void>((resolve) => {
      markers.set(path, () => {
        onSeen();
        resolve();
      });
    });
    let attempt = 0;
    while (markers.has(path)) {
      await writeFile(join(folder, path), String(attempt));
      attempt += 1;
      await Promise.race([
        seen,
        new Promise((resolve) => setTimeout(resolve, markerRetryMs)),
      ]);
    }
    await rm(join(folder, path), { force: true });
  };

  await markerSeen(() => {
    listening = true;
  });
  for (const path of await filesUnder(folder, "", ignored)) {
    const file = await readForSync(folder, path);
    if (file !== null && file !== "folder") {
      known.set(path, knownFile(path, file, null));
    }
  }

  return {
    serverWrote: (message) => {
      if (message.type !== "file.update") return;
      if (message.content === null) {
        known.delete(message.path);
        return;
      }
      known.set(
        message.path,
        knownFile(
          message.path,
          textFile(message.path, message.content),
          message.version,
        ),
      );
    },
    runtimeWrote: (path, content) => {
      const before = known.get(path);
      const version = before?.version ?? null;
      known.set(path, knownFile(path, textFile(path, content), version));
      return { version, before: before?.page ?? null };
    },
    settled: async () => {
      if (closed) return;
      await markerSeen();
      reportState();
      for (;;) {
        while (timer !== null) await sleep(settleMs);
        await work;
        if (leaving.size === 0) return;
        await Promise.all([...leaving.values()].map((left) => left.gone));
      }
    },
    close: () => {
      closed = true;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      if (stateTimer !== null) clearTimeout(stateTimer);
      for (const left of leaving.values()) {
        clearTimeout(left.timer);
        left.finish();
      }
      leaving.clear();
      for (const seen of markers.values()) seen();
      markers.clear();
      watcher.close();
    },
  };
}
