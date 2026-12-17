import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  lstat,
  mkdir,
  open,
  readFile,
  readlink,
  rename,
  rm,
  stat,
} from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";

const noLinkAnywhereOnDarwin = 0x20000000;
const darwin = process.platform === "darwin";
const linux = process.platform === "linux";

interface PinnedFolder {
  at: (name: string) => string;
  noLinks: number;
  dev: bigint | null;
  close: () => Promise<void>;
}

function codeOf(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : undefined;
}

function changed(): Error {
  return Object.assign(new Error("The path changed while it was opened"), {
    code: "ECHANGED",
  });
}

function refuseLoop(error: unknown): never {
  throw codeOf(error) === "ELOOP" ? changed() : error;
}

async function procFolder(handle: FileHandle, real: string) {
  const opened = `/proc/self/fd/${String(handle.fd)}`;
  const where = await readlink(opened).catch(() => null);
  if (where !== null && where !== real) throw changed();
  return where === null ? null : opened;
}

async function volumeFolder(dev: bigint, ino: bigint) {
  const byId = `/.vol/${String(dev)}/${String(ino)}`;
  const found = await stat(byId, { bigint: true }).catch(() => null);
  if (found?.dev === dev && found.ino === ino) return byId;
  const volumeRoot = `/.vol/${String(dev)}/2`;
  if ((await stat(volumeRoot).catch(() => null)) !== null) throw changed();
  return null;
}

async function pinFolder(real: string): Promise<PinnedFolder> {
  if (!darwin && !linux) {
    const at = (name: string) => join(real, name);
    return { at, noLinks: 0, dev: null, close: () => Promise.resolve() };
  }
  const anywhere = darwin ? noLinkAnywhereOnDarwin : 0;
  const handle = await open(
    real,
    constants.O_RDONLY | constants.O_DIRECTORY | anywhere,
  ).catch(refuseLoop);
  try {
    const { dev, ino } = await handle.stat({ bigint: true });
    const byId = linux
      ? await procFolder(handle, real)
      : await volumeFolder(dev, ino);
    const noLinks = byId === null && darwin ? anywhere : constants.O_NOFOLLOW;
    const at = (name: string) => join(byId ?? real, name);
    return { at, noLinks, dev, close: () => handle.close() };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

async function inFolder<T>(
  real: string,
  work: (folder: PinnedFolder) => Promise<T>,
): Promise<T> {
  const folder = await pinFolder(real);
  try {
    return await work(folder);
  } finally {
    await folder.close();
  }
}

function openIn(
  folder: PinnedFolder,
  name: string,
  flags: number,
): Promise<FileHandle> {
  return open(folder.at(name), flags | folder.noLinks, 0o666).catch(refuseLoop);
}

async function closing<T>(
  handle: FileHandle,
  work: (handle: FileHandle) => Promise<T>,
): Promise<T> {
  try {
    return await work(handle);
  } finally {
    await handle.close();
  }
}

export function readCheckedFile(real: string): Promise<Buffer> {
  return inFolder(dirname(real), async (folder) =>
    closing(await openIn(folder, basename(real), constants.O_RDONLY), (file) =>
      file.readFile(),
    ),
  );
}

export async function readCheckedText(real: string): Promise<string> {
  return (await readCheckedFile(real)).toString("utf8");
}

export type CheckedEntry =
  | { kind: "folder" }
  | { kind: "file"; size: number; mtimeMs: number; bytes: Buffer | null };

async function entryByPath(
  real: string,
  limit: number,
): Promise<CheckedEntry | null> {
  const info = await lstat(real);
  if (info.isDirectory()) return { kind: "folder" };
  if (!info.isFile()) return null;
  const bytes = info.size > limit ? null : await readFile(real);
  return {
    kind: "file",
    size: info.size,
    mtimeMs: info.mtimeMs,
    bytes,
  } as const;
}

export function readCheckedEntry(
  real: string,
  limit: number,
): Promise<CheckedEntry | null> {
  if (!darwin && !linux) return entryByPath(real, limit);
  const flags = constants.O_RDONLY | constants.O_NONBLOCK;
  return inFolder(dirname(real), async (folder) =>
    closing(await openIn(folder, basename(real), flags), async (file) => {
      const info = await file.stat();
      if (info.isDirectory()) return { kind: "folder" };
      if (!info.isFile()) return null;
      const bytes = info.size > limit ? null : await file.readFile();
      return { kind: "file", size: info.size, mtimeMs: info.mtimeMs, bytes };
    }),
  );
}

export function writeCheckedFile(real: string, content: string): Promise<void> {
  const flags = constants.O_WRONLY | constants.O_CREAT;
  return inFolder(dirname(real), async (folder) =>
    closing(await openIn(folder, basename(real), flags), async (file) => {
      await file.truncate(0);
      await file.writeFile(content);
    }),
  );
}

export function inCheckedFolder<T>(
  real: string,
  work: (at: (name: string) => string) => Promise<T>,
): Promise<T> {
  return inFolder(real, (folder) => work(folder.at));
}

async function scratchBeside(
  folder: PinnedFolder,
  scratch: string | undefined,
): Promise<PinnedFolder | null> {
  if (scratch === undefined) return null;
  const pinned = await pinFolder(scratch).catch(() => null);
  if (pinned === null || pinned.dev === folder.dev) return pinned;
  await pinned.close();
  return null;
}

export function replaceCheckedFile(
  real: string,
  content: string | Buffer,
  replacing: () => void = () => undefined,
  scratch?: string,
): Promise<void> {
  const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL;
  const temporary = `.conotes-${randomUUID()}.tmp`;
  return inFolder(dirname(real), async (folder) => {
    const pinned = await scratchBeside(folder, scratch);
    const holder = pinned ?? folder;
    try {
      await closing(await openIn(holder, temporary, flags), async (file) => {
        await file.writeFile(content);
        await file.datasync();
      });
      replacing();
      await rename(holder.at(temporary), folder.at(basename(real)));
    } catch (error) {
      await rm(holder.at(temporary), { force: true });
      throw error;
    } finally {
      await pinned?.close();
    }
  });
}

export async function moveCheckedFile(
  from: string,
  to: string,
): Promise<boolean> {
  try {
    await inFolder(dirname(from), (source) =>
      inFolder(dirname(to), (target) =>
        rename(source.at(basename(from)), target.at(basename(to))),
      ),
    );
    return true;
  } catch (error) {
    if (codeOf(error) === "ENOENT") return false;
    throw error;
  }
}

export async function removeCheckedFile(real: string): Promise<void> {
  try {
    await inFolder(dirname(real), (folder) =>
      rm(folder.at(basename(real)), { force: true }),
    );
  } catch (error) {
    if (codeOf(error) !== "ENOENT") throw error;
  }
}

async function folderExists(real: string): Promise<boolean> {
  try {
    await inFolder(real, () => Promise.resolve());
    return true;
  } catch (error) {
    if (codeOf(error) === "ENOENT") return false;
    throw error;
  }
}

export async function makeCheckedFolders(
  root: string,
  folder: string,
): Promise<void> {
  const inside = relative(root, folder);
  if (inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
    throw new Error(`${folder} is outside ${root}`);
  }
  if (await folderExists(folder)) return;
  let current = root;
  for (const part of inside.split(sep)) {
    await inFolder(current, (parent) =>
      mkdir(parent.at(part)).catch((error: unknown) => {
        if (codeOf(error) !== "EEXIST") throw error;
      }),
    );
    current = join(current, part);
  }
}
