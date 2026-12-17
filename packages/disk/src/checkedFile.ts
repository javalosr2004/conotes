import { randomUUID } from "node:crypto";
import {
  constants,
  lstatSync,
  mkdirSync,
  renameSync,
  unlinkSync,
} from "node:fs";
import type { Stats } from "node:fs";
import { lstat, readFile } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { changed, codeOf, inFolder, pinFolder } from "./pinnedFolder";
import type { PinnedFolder } from "./pinnedFolder";

const pinned = process.platform === "darwin" || process.platform === "linux";
const readFlags = constants.O_RDONLY | constants.O_NONBLOCK;

export async function closing<T>(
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
    closing(await folder.open(basename(real), readFlags), async (file) => {
      if (!(await file.stat()).isFile()) {
        throw new Error(`${real} is not a file`);
      }
      return file.readFile();
    }),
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
  if (!pinned) return entryByPath(real, limit);
  return inFolder(dirname(real), async (folder) =>
    closing(await folder.open(basename(real), readFlags), async (file) => {
      const info = await file.stat();
      if (info.isDirectory()) return { kind: "folder" };
      if (!info.isFile()) return null;
      const bytes = info.size > limit ? null : await file.readFile();
      return { kind: "file", size: info.size, mtimeMs: info.mtimeMs, bytes };
    }),
  );
}

export function entryIn(folder: PinnedFolder, name: string): Stats | undefined {
  return folder.act((here) => lstatSync(here(name), { throwIfNoEntry: false }));
}

export function scratchName(): string {
  return `.conotes-${randomUUID()}.tmp`;
}

export function discard(folder: PinnedFolder, name: string): void {
  try {
    folder.act((here) => {
      unlinkSync(here(name));
    });
  } catch {
    return;
  }
}

export async function withTemporary<T>(
  holder: PinnedFolder,
  content: string | Buffer,
  replaced: Stats | undefined,
  work: (temporary: string) => Promise<T> | T,
): Promise<T> {
  const temporary = scratchName();
  const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL;
  try {
    await closing(await holder.open(temporary, flags), async (file) => {
      await file.writeFile(content);
      if (replaced?.isFile() === true) await file.chmod(replaced.mode & 0o7777);
      await file.datasync();
    });
    return await work(temporary);
  } finally {
    discard(holder, temporary);
  }
}

export function moveInto(
  folder: PinnedFolder,
  holder: PinnedFolder,
  from: string,
  to: string,
): void {
  folder.act((here) => {
    renameSync(holder === folder ? here(from) : holder.path(from), here(to));
  });
}

export function writeCheckedFile(real: string, content: string): Promise<void> {
  const name = basename(real);
  return inFolder(dirname(real), async (folder) => {
    const now = entryIn(folder, name);
    if (now?.isSymbolicLink() === true) throw changed();
    if (now?.isFile() === true && (now.mode & 0o200) === 0) {
      throw Object.assign(new Error(`${real} is read-only`), {
        code: "EACCES",
      });
    }
    await withTemporary(folder, content, now, (temporary) => {
      moveInto(folder, folder, temporary, name);
    });
  });
}

export interface Scratch {
  root: string;
  folder: string;
}

async function scratchFor(
  { root, folder: real }: Scratch,
  folder: PinnedFolder,
): Promise<PinnedFolder | null> {
  const made = await makeCheckedFolders(root, real).then(
    () => true,
    () => false,
  );
  const scratch = made ? await pinFolder(real).catch(() => null) : null;
  if (scratch === null || scratch.dev === folder.dev) return scratch;
  await scratch.close();
  return null;
}

export async function withScratch<T>(
  staging: Scratch,
  folder: PinnedFolder,
  work: (holder: PinnedFolder) => Promise<T>,
): Promise<T> {
  const scratch = await scratchFor(staging, folder);
  try {
    return await work(scratch ?? folder);
  } finally {
    await scratch?.close();
  }
}

export function replaceCheckedFile(
  staging: Scratch,
  real: string,
  content: string | Buffer,
  replacing: () => void = () => undefined,
): Promise<void> {
  const name = basename(real);
  return inFolder(dirname(real), (folder) =>
    withScratch(staging, folder, (holder) =>
      withTemporary(holder, content, entryIn(folder, name), (temporary) => {
        replacing();
        moveInto(folder, holder, temporary, name);
      }),
    ),
  );
}

export async function moveCheckedFile(
  from: string,
  to: string,
): Promise<boolean> {
  const aside = scratchName();
  try {
    await inFolder(dirname(from), (source) =>
      inFolder(dirname(to), (target) => {
        moveInto(source, source, basename(from), aside);
        try {
          moveInto(target, source, aside, basename(to));
        } catch (error) {
          try {
            moveInto(source, source, aside, basename(from));
          } catch {
            throw new Error(
              `${from} could not be moved or put back; it is kept at ${join(source.real, aside)}`,
              { cause: error },
            );
          }
          throw codeOf(error) === "ENOENT" ? changed() : error;
        }
      }),
    );
    return true;
  } catch (error) {
    if (codeOf(error) === "ENOENT") return false;
    throw error;
  }
}

export async function removeCheckedFile(real: string): Promise<void> {
  try {
    await inFolder(dirname(real), (folder) => {
      folder.act((here) => {
        unlinkSync(here(basename(real)));
      });
    });
  } catch (error) {
    if (codeOf(error) !== "ENOENT") throw error;
  }
}

async function folderExists(real: string): Promise<boolean> {
  try {
    await inFolder(real, () => undefined);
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
    await inFolder(current, (parent) => {
      parent.act((here) => {
        try {
          mkdirSync(here(part));
        } catch (error) {
          if (codeOf(error) !== "EEXIST") throw error;
        }
      });
    });
    current = join(current, part);
  }
}
