import { randomUUID } from "node:crypto";
import { watch } from "node:fs";
import { mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, posix } from "node:path";
import { freeName } from "../folders/freeName";
import { setTimeout as sleep } from "node:timers/promises";
import { ignoreFileNames, isStatePath } from "@conotes/core";
import { makeCheckedFolders, replaceCheckedFile } from "@conotes/disk";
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
import { beforeOf, KnownFiles, respelledPath } from "./knownFiles";
import type { BeforeField } from "./knownFiles";

export interface FolderWatcher {
  ready: () => Promise<void>;
  knownHash: (path: string) => string | null;
  serverWrote: (message: ServerToRuntimeMessage) => void;
  runtimeWrote: (
    path: string,
    content: string,
  ) => { version: number | null } & BeforeField;
  writing: <T>(write: () => Promise<T>) => Promise<T>;
  addFile: (path: string, bytes: Buffer) => Promise<string>;
  settled: () => Promise<void>;
  close: () => void;
}

export interface SyncedWatcher extends FolderWatcher {
  respelled: (from: string, to: string) => void;
}

export type FileReport = Extract<
  RuntimeToServerMessage,
  {
    type:
      | "file.changed"
      | "file.moved"
      | "file.removed"
      | "file.opaque"
      | "state.changed";
  }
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

export interface WatchOptions {
  seed?: ReadonlyMap<string, KnownFile>;
  opaque?: (path: string) => void;
  reportsFolders?: boolean;
}

export async function watchFolder(
  folder: string,
  send: (message: FileReport) => void,
  settleMs = 50,
  options: WatchOptions = {},
): Promise<SyncedWatcher> {
  let ignored = await loadIgnored(folder);
  const known = new KnownFiles();
  const folders = new Set<string>();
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
    known.set(path, knownFile(file, before?.version ?? null));
    if (file.text === null) {
      if (options.opaque) options.opaque(path);
      else send({ v: 1, type: "file.opaque", path });
      return;
    }
    send({
      v: 1,
      type: "file.changed",
      path,
      baseVersion: before?.version ?? null,
      content: file.text,
      ...beforeOf(before),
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
    for (const [from, file] of known.entries()) {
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
    const emptied = new Set<string>();
    const under = (path: string) => (old: string) =>
      old === path || old.startsWith(`${path}/`);
    for (const path of paths) {
      const file = await readForSync(folder, path);
      if (file === "folder" && !ignored(path, true)) {
        folders.add(path);
        for (const inside of await filesUnder(folder, path, ignored, folders)) {
          const read = await readForSync(folder, inside);
          if (read !== null && read !== "folder") appeared.set(inside, read);
        }
      } else if (file !== null && file !== "folder" && !ignored(path, false)) {
        appeared.set(path, file);
      } else if (file === null) {
        for (const old of [...known.paths()].filter(under(path))) {
          removed.add(old);
        }
        if (folders.has(path)) emptied.add(path);
        for (const old of [...folders].filter(under(path))) folders.delete(old);
      }
    }
    if (options.reportsFolders === true) {
      for (const path of emptied) {
        if (![...removed].some(under(path))) {
          send({ v: 1, type: "file.removed", path });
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
  const seed = options.seed;
  for (const path of await filesUnder(folder, "", ignored, folders)) {
    const file = await readForSync(folder, path);
    if (file === null || file === "folder") continue;
    const seeded = seed?.get(path);
    if (seed === undefined || seeded?.hash === file.hash) {
      known.set(path, knownFile(file, seeded?.version ?? null));
    } else {
      if (seeded !== undefined) known.set(path, seeded);
      queue(path);
    }
  }
  for (const [path, seeded] of seed ?? []) {
    if (known.has(path)) continue;
    known.set(path, seeded);
    queue(path);
  }

  return {
    ready: () => Promise.resolve(),
    knownHash: (path) => known.get(path)?.hash ?? null,
    serverWrote: (message) => {
      if (message.type === "file.listed") {
        known.set(message.path, {
          hash: message.sha256,
          version: null,
          id: null,
          text: null,
        });
        return;
      }
      if (message.type !== "file.update") return;
      if (message.content === null) {
        known.delete(message.path);
        return;
      }
      known.set(
        message.path,
        knownFile(textFile(message.path, message.content), message.version),
      );
    },
    respelled: (from, to) => {
      known.respell(from, to);
      for (const path of [...folders]) {
        const now = respelledPath(path, from, to);
        if (now === null) continue;
        folders.delete(path);
        folders.add(now);
      }
    },
    runtimeWrote: (path, content) => {
      const before = known.get(path);
      const version = before?.version ?? null;
      known.set(path, knownFile(textFile(path, content), version));
      return { version, ...beforeOf(before) };
    },
    writing: (write) => {
      const result = work.then(write);
      work = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    },
    addFile: (path, bytes) => {
      const result = work.then(async () => {
        const root = await realpath(folder);
        const inside = dirname(join(root, path));
        await makeCheckedFolders(root, inside);
        const name = await freeName(inside, basename(path));
        const scratch = { root, folder: join(root, markerFolder) };
        await replaceCheckedFile(scratch, join(inside, name), bytes);
        return posix.join(posix.dirname(path), name);
      });
      work = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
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
