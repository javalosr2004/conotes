import { watch } from "node:fs";
import { ignoreFileNames } from "@conotes/core";
import type {
  RuntimeToServerMessage,
  ServerToRuntimeMessage,
} from "@conotes/protocol";
import {
  filesUnder,
  hashText,
  idOf,
  loadIgnored,
  readForSync,
} from "./folderState";
import type { KnownFile, ReadFile } from "./folderState";

export interface FolderWatcher {
  serverWrote: (message: ServerToRuntimeMessage) => void;
  settled: () => Promise<void>;
  close: () => void;
}

export async function watchFolder(
  folder: string,
  send: (message: RuntimeToServerMessage) => void,
  settleMs = 50,
): Promise<FolderWatcher> {
  let ignored = await loadIgnored(folder);
  const known = new Map<string, KnownFile>();
  for (const path of await filesUnder(folder, "", ignored)) {
    const file = await readForSync(folder, path);
    if (file !== null && file !== "folder") {
      known.set(path, { hash: file.hash, version: null, id: file.id });
    }
  }
  const pending = new Set<string>();
  const graceMs = Math.max(250, settleMs * 5);
  const leaving = new Map<
    string,
    { path: string; file: KnownFile; timer: NodeJS.Timeout }
  >();
  let timer: NodeJS.Timeout | null = null;
  let work: Promise<void> = Promise.resolve();

  const changed = (path: string, file: ReadFile): void => {
    const before = known.get(path);
    if (before?.hash === file.hash) return;
    known.set(path, {
      hash: file.hash,
      version: before?.version ?? null,
      id: file.id,
    });
    if (file.text === null) return;
    send({
      v: 1,
      type: "file.changed",
      path,
      baseVersion: before?.version ?? null,
      content: file.text,
    });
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
      if (before?.id) {
        const id = before.id;
        const timer = setTimeout(() => {
          leaving.delete(id);
          send({ v: 1, type: "file.removed", path });
        }, graceMs);
        leaving.set(id, { path, file: before, timer });
      } else {
        send({ v: 1, type: "file.removed", path });
      }
    }
    for (const [path, file] of appeared) {
      const left = file.id === null ? undefined : leaving.get(file.id);
      if (left !== undefined && file.id !== null && !known.has(path)) {
        clearTimeout(left.timer);
        leaving.delete(file.id);
        known.set(path, left.file);
        send({ v: 1, type: "file.moved", from: left.path, to: path });
      }
    }
    for (const [path, file] of appeared) changed(path, file);
  };

  const watcher = watch(folder, { recursive: true }, (_event, name) => {
    if (name === null) return;
    const path = name.split("\\").join("/");
    if (
      path.split("/").some((part) => part === ".conotes" || part === ".git")
    ) {
      return;
    }
    pending.add(path);
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      const paths = [...pending];
      pending.clear();
      work = work
        .then(() => settle(paths))
        .catch((error: unknown) => {
          console.error("The folder watcher failed", error);
        });
    }, settleMs);
  });

  return {
    serverWrote: (message) => {
      if (message.type !== "file.update") return;
      if (message.content === null) {
        known.delete(message.path);
        return;
      }
      known.set(message.path, {
        hash: hashText(message.content),
        version: message.version,
        id: idOf(message.path, message.content),
      });
    },
    settled: async () => {
      while (timer !== null || pending.size > 0 || leaving.size > 0) {
        await new Promise((resolve) => setTimeout(resolve, settleMs));
      }
      await work;
    },
    close: () => {
      if (timer !== null) clearTimeout(timer);
      for (const left of leaving.values()) clearTimeout(left.timer);
      watcher.close();
    },
  };
}
