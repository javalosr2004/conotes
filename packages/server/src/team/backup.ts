import { constants } from "node:fs";
import {
  access,
  chmod,
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rename,
  rm,
} from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import { stateFolderName } from "@conotes/core";
import { realPath } from "../disk/realTarget";
import type { Store } from "../store/store";
import { openStore } from "../store/store";
import { takeLock } from "../workspace/lockFile";
import { existingWorkspaceFolder } from "./workspaceFolders";

export type PausedCopy = (
  workspaceId: string,
  copy: (folder: string) => Promise<void>,
) => Promise<void>;

const notCopied = new Set([
  join(stateFolderName, "lock"),
  join(stateFolderName, "tmp"),
]);

function isInside(folder: string, path: string): boolean {
  const inside = relative(folder, path);
  return !inside.startsWith("..") && !isAbsolute(inside);
}

async function entriesOrNull(path: string): Promise<string[] | null> {
  try {
    return await readdir(path);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

async function checkedTarget(
  dataFolder: string,
  target: string,
): Promise<string> {
  const data = await realpath(dataFolder);
  const into = await realPath(target);
  if (isInside(data, into)) {
    throw new Error(`Back up to a folder outside the data folder ${data}`);
  }
  if (((await entriesOrNull(into))?.length ?? 0) > 0) {
    throw new Error(`Back up to a new or empty folder; ${into} holds files`);
  }
  return into;
}

async function copyTeam(
  dataFolder: string,
  into: string,
  store: Store,
  pausedCopy: PausedCopy,
): Promise<void> {
  if (await entriesOrNull(join(dataFolder, "plugins")))
    await cp(join(dataFolder, "plugins"), join(into, "plugins"), {
      recursive: true,
      verbatimSymlinks: true,
    });
  await store.backup(join(into, "conotes.db"));
  await copyFile(
    join(dataFolder, "secret"),
    join(into, "secret"),
    constants.COPYFILE_EXCL,
  );
  await chmod(join(into, "secret"), 0o600);
  await mkdir(join(into, "workspaces"), { mode: 0o700 });
  for (const { id } of store.workspaces.all()) {
    await pausedCopy(id, (folder) =>
      cp(folder, join(into, "workspaces", id), {
        recursive: true,
        verbatimSymlinks: true,
        errorOnExist: true,
        force: false,
        filter: (source) => !notCopied.has(relative(folder, source)),
      }),
    );
  }
}

export async function backUpTeam(
  dataFolder: string,
  target: string,
  store: Store,
  pausedCopy: PausedCopy,
): Promise<void> {
  await copyTeamTo(
    dataFolder,
    await checkedTarget(dataFolder, target),
    store,
    pausedCopy,
  );
}

export async function copyTeamTo(
  dataFolder: string,
  into: string,
  store: Store,
  pausedCopy: PausedCopy,
): Promise<void> {
  await mkdir(dirname(into), { recursive: true, mode: 0o700 });
  const partial = await mkdtemp(
    join(dirname(into), `.${basename(into)}.partial-`),
  );
  try {
    await copyTeam(dataFolder, partial, store, pausedCopy);
    await rename(partial, into);
  } catch (error) {
    await rm(partial, { recursive: true, force: true });
    throw error;
  }
}

export async function backUpStoppedTeam(
  dataFolder: string,
  target: string,
): Promise<void> {
  const database = join(dataFolder, "conotes.db");
  await access(database).catch(() => {
    throw new Error(`${dataFolder} holds no CoNotes team data`);
  });
  process.umask(0o077);
  const releaseLock = await takeLock(join(dataFolder, "lock"));
  try {
    const store = await openStore(database);
    try {
      await backUpTeam(dataFolder, target, store, async (id, copy) => {
        const folder = await existingWorkspaceFolder(store, dataFolder, id);
        if (folder !== null) await copy(folder);
      });
    } finally {
      store.close();
    }
  } finally {
    await releaseLock();
  }
}
