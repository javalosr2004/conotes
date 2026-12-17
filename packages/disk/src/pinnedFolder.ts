import { constants, lstatSync } from "node:fs";
import { open, readlink } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { join } from "node:path";

const noLinkAnywhereOnDarwin = 0x20000000;

export interface PinnedFolder {
  real: string;
  open: (name: string, flags: number, mode?: number) => Promise<FileHandle>;
  path: (name: string) => string;
  act: <T>(work: (here: (name: string) => string) => T) => T;
  dev: bigint | null;
  close: () => Promise<void>;
}

export function codeOf(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : undefined;
}

export function changed(): Error {
  return Object.assign(new Error("The path changed while it was opened"), {
    code: "ECHANGED",
  });
}

function refuseLoop(error: unknown): never {
  throw codeOf(error) === "ELOOP" ? changed() : error;
}

function opener(path: (name: string) => string, noLinks: number) {
  return (name: string, flags: number, mode = 0o666) =>
    open(path(name), flags | noLinks, mode).catch(refuseLoop);
}

async function pinOnLinux(real: string): Promise<PinnedFolder> {
  const handle = await open(real, constants.O_RDONLY | constants.O_DIRECTORY);
  try {
    const opened = `/proc/self/fd/${String(handle.fd)}`;
    const where = await readlink(opened).catch(() => null);
    if (where === null) {
      throw new Error("CoNotes needs /proc to change files safely");
    }
    if (where !== real) throw changed();
    const { dev } = await handle.stat({ bigint: true });
    const path = (name: string) => join(opened, name);
    return {
      real,
      open: opener(path, constants.O_NOFOLLOW),
      path,
      act: (work) => work(path),
      dev,
      close: () => handle.close(),
    };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

function currentFolder(): string {
  try {
    return process.cwd();
  } catch {
    return "/";
  }
}

function enter(real: string, dev: bigint, ino: bigint): void {
  try {
    process.chdir(real);
  } catch (error) {
    const code = codeOf(error);
    if (code === "ENOENT" || code === "ENOTDIR" || code === "ELOOP") {
      throw changed();
    }
    throw error;
  }
  const here = lstatSync(".", { bigint: true });
  if (here.dev !== dev || here.ino !== ino) throw changed();
}

function leave(before: string): void {
  try {
    process.chdir(before);
  } catch {
    process.chdir("/");
  }
}

async function pinOnDarwin(real: string): Promise<PinnedFolder> {
  const handle = await open(
    real,
    constants.O_RDONLY | constants.O_DIRECTORY | noLinkAnywhereOnDarwin,
  ).catch(refuseLoop);
  try {
    const { dev, ino } = await handle.stat({ bigint: true });
    const path = (name: string) => join(real, name);
    return {
      real,
      open: opener(path, noLinkAnywhereOnDarwin),
      path,
      act: (work) => {
        const before = currentFolder();
        try {
          enter(real, dev, ino);
          return work((name) => name);
        } finally {
          leave(before);
        }
      },
      dev,
      close: () => handle.close(),
    };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

function pinByPath(real: string): Promise<PinnedFolder> {
  const path = (name: string) => join(real, name);
  return Promise.resolve({
    real,
    open: opener(path, 0),
    path,
    act: (work) => work(path),
    dev: null,
    close: () => Promise.resolve(),
  });
}

export function pinFolder(real: string): Promise<PinnedFolder> {
  if (process.platform === "linux") return pinOnLinux(real);
  if (process.platform === "darwin") return pinOnDarwin(real);
  return pinByPath(real);
}

export async function inFolder<T>(
  real: string,
  work: (folder: PinnedFolder) => Promise<T> | T,
): Promise<T> {
  const folder = await pinFolder(real);
  try {
    return await work(folder);
  } finally {
    await folder.close();
  }
}
