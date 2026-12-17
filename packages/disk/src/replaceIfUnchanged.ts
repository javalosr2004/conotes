import { constants, linkSync, lstatSync, renameSync } from "node:fs";
import type { Stats } from "node:fs";
import { basename, dirname, join } from "node:path";
import {
  closing,
  discard,
  entryIn,
  moveInto,
  scratchName,
  withScratch,
  withTemporary,
} from "./checkedFile";
import type { Scratch } from "./checkedFile";
import { codeOf, inFolder } from "./pinnedFolder";
import type { PinnedFolder } from "./pinnedFolder";

const readFlags = constants.O_RDONLY | constants.O_NONBLOCK;

function sameFile(now: Stats | undefined, checked: Stats | undefined): boolean {
  if (now === undefined || checked === undefined) return now === checked;
  return (
    now.ino === checked.ino &&
    now.size === checked.size &&
    now.mtimeMs === checked.mtimeMs
  );
}

async function readSame(
  folder: PinnedFolder,
  name: string,
  checked: Stats,
): Promise<Buffer | null> {
  const opened = await folder.open(name, readFlags).catch((error: unknown) => {
    if (codeOf(error) === "ENOENT" || codeOf(error) === "ECHANGED") return null;
    throw error;
  });
  if (opened === null) return null;
  return closing(opened, async (file) =>
    sameFile(await file.stat(), checked) ? file.readFile() : null,
  );
}

function keep(
  folder: PinnedFolder,
  holder: PinnedFolder,
  name: string,
  kept: string,
  checked: Stats,
): boolean | null {
  try {
    holder.act((here) => {
      linkSync(folder.path(name), here(kept));
    });
  } catch (error) {
    return codeOf(error) === "ENOENT" ? null : false;
  }
  if (entryIn(holder, kept)?.ino === checked.ino) return true;
  discard(holder, kept);
  return null;
}

async function keptIsUnchanged(
  holder: PinnedFolder,
  kept: string,
  unchanged: (bytes: Buffer | null) => boolean,
): Promise<boolean> {
  const file = await holder.open(kept, readFlags);
  return unchanged(await closing(file, (opened) => opened.readFile()));
}

async function swapIn(
  folder: PinnedFolder,
  holder: PinnedFolder,
  name: string,
  content: string,
  unchanged: (bytes: Buffer | null) => boolean,
  replacing: () => void,
): Promise<boolean> {
  const checked = entryIn(folder, name);
  const kept = scratchName();
  const edit = { keep: false };
  try {
    return await withTemporary(holder, content, checked, async (temporary) => {
      let bytes: Buffer | null = null;
      let linked: boolean | null = false;
      if (checked?.isFile() === true) {
        bytes = await readSame(folder, name, checked);
        if (bytes === null) return false;
        linked = keep(folder, holder, name, kept, checked);
        if (linked === null) return false;
      }
      if (!unchanged(bytes)) return false;
      replacing();
      const swapped = folder.act((here) => {
        const now = lstatSync(here(name), { throwIfNoEntry: false });
        if (!sameFile(now, checked)) return false;
        renameSync(holder.path(temporary), here(name));
        return true;
      });
      if (!swapped) return false;
      if (!linked || (await keptIsUnchanged(holder, kept, unchanged))) {
        return true;
      }
      try {
        moveInto(folder, holder, kept, name);
      } catch (error) {
        edit.keep = true;
        throw new Error(
          `An edit made during the save could not be put back; it is kept at ${join(holder.real, kept)}`,
          { cause: error },
        );
      }
      return false;
    });
  } catch (error) {
    if (codeOf(error) === "ENOENT") return false;
    throw error;
  } finally {
    if (!edit.keep) discard(holder, kept);
  }
}

export function replaceCheckedFileIfUnchanged(
  staging: Scratch,
  real: string,
  content: string,
  unchanged: (bytes: Buffer | null) => boolean,
  replacing: () => void,
): Promise<boolean> {
  return inFolder(dirname(real), (folder) =>
    withScratch(staging, folder, (holder) =>
      swapIn(folder, holder, basename(real), content, unchanged, replacing),
    ),
  );
}
