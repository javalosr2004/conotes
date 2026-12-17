import { mkdir, open, readdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { stateFolderName } from "@conotes/core";
import { readTextOrNull, writeAtomically } from "./files";
import { WritePause } from "./writePause";

const keptFiles = new Set([
  ".gitignore",
  "key",
  "workspace.json",
  "written.json",
  "order.json",
  "favorites.json",
  "mentions.json",
]);
const keptFolders = ["threads", "jobs"];
const privateFiles = new Set(["key"]);

function isKept(path: string): boolean {
  const top = path.split("/")[0] ?? "";
  return keptFiles.has(path) || (keptFolders.includes(top) && top !== path);
}

async function filesBelow(root: string, start: string): Promise<string[]> {
  const entries = await readdir(join(root, start), {
    withFileTypes: true,
  }).catch(() => []);
  const files: string[] = [];
  for (const entry of entries) {
    const path = `${start}/${entry.name}`;
    if (entry.isDirectory()) files.push(...(await filesBelow(root, path)));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

async function readOrNull(path: string): Promise<string | null> {
  return readTextOrNull(path).catch(() => null);
}

export class StateFiles {
  private readonly copies = new Map<string, string>();
  private readonly queues = new Map<string, Promise<unknown>>();
  private written: () => void = () => undefined;
  readonly pause = new WritePause();

  private constructor(readonly folder: string) {}

  static async load(folder: string): Promise<StateFiles> {
    const state = new StateFiles(folder);
    const root = state.path();
    const paths = [
      ...keptFiles,
      ...(
        await Promise.all(keptFolders.map((name) => filesBelow(root, name)))
      ).flat(),
    ];
    for (const path of paths) {
      const text = await readOrNull(state.path(path));
      if (text !== null) state.copies.set(path, text);
    }
    return state;
  }

  path(...parts: string[]): string {
    return join(this.folder, stateFolderName, ...parts);
  }

  onWrite(listener: () => void): void {
    this.written = listener;
  }

  read(path: string): Promise<string | null> {
    return readTextOrNull(this.path(path));
  }

  write(path: string, text: string): Promise<void> {
    return this.inQueue(path, async () => {
      await writeAtomically(
        this.path("tmp"),
        this.path(path),
        text,
        undefined,
        privateFiles.has(path) ? 0o600 : undefined,
      );
      if (isKept(path)) this.copies.set(path, text);
      this.written();
    });
  }

  append(path: string, text: string): Promise<void> {
    return this.inQueue(path, async () => {
      await mkdir(dirname(this.path(path)), { recursive: true });
      const handle = await open(this.path(path), "a");
      try {
        await handle.appendFile(text);
        await handle.datasync();
      } finally {
        await handle.close();
      }
      if (isKept(path)) {
        this.copies.set(path, (this.copies.get(path) ?? "") + text);
      }
    });
  }

  remove(path: string): Promise<void> {
    return this.inQueue(path, async () => {
      await rm(this.path(path), { force: true });
      this.copies.delete(path);
    });
  }

  async changed(path: string, putBack: boolean): Promise<void> {
    const paths = new Set(
      [...this.copies.keys()].filter((kept) => kept.startsWith(`${path}/`)),
    );
    if (isKept(path)) paths.add(path);
    for (const kept of paths) {
      await this.inQueue(kept, () => this.settle(kept, putBack));
    }
  }

  private async settle(path: string, putBack: boolean): Promise<void> {
    const onDisk = await readOrNull(this.path(path));
    const copy = this.copies.get(path) ?? null;
    if (onDisk === copy) return;
    if (!putBack) {
      if (onDisk === null) this.copies.delete(path);
      else this.copies.set(path, onDisk);
      return;
    }
    if (copy === null) {
      await rm(this.path(path), { force: true, recursive: true });
      return;
    }
    await writeAtomically(
      this.path("tmp"),
      this.path(path),
      copy,
      undefined,
      privateFiles.has(path) ? 0o600 : undefined,
    );
  }

  async drain(): Promise<void> {
    while (this.queues.size > 0) await Promise.all(this.queues.values());
  }

  private inQueue<T>(path: string, work: () => Promise<T>): Promise<T> {
    const result = (this.queues.get(path) ?? Promise.resolve()).then(() =>
      this.pause.during(work),
    );
    const settled = result.catch(() => undefined);
    this.queues.set(path, settled);
    void settled.then(() => {
      if (this.queues.get(path) === settled) this.queues.delete(path);
    });
    return result;
  }
}
