import { constants } from "node:fs";
import { access, chmod, copyFile, cp, mkdir, readdir } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { stateFolderName } from "@conotes/core";
import type { Store } from "../store/store";
import { openStore } from "../store/store";
import { takeLock } from "../workspace/lockFile";

export type PausedCopy = (
  workspaceId: string,
  copy: (folder: string) => Promise<void>,
) => Promise<void>;

const notCopied = new Set([
  join(stateFolderName, "lock"),
  join(stateFolderName, "tmp"),
]);

async function emptyFolder(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
  if ((await readdir(path)).length > 0) {
    throw new Error(`Back up to a new or empty folder; ${path} holds files`);
  }
  await chmod(path, 0o700);
}

export async function backUpTeam(
  dataFolder: string,
  target: string,
  store: Store,
  pausedCopy: PausedCopy,
): Promise<void> {
  const into = resolve(target);
  const workspaces = join(resolve(dataFolder), "workspaces");
  if (into === workspaces || into.startsWith(workspaces + sep)) {
    throw new Error(`Back up to a folder outside ${workspaces}`);
  }
  await emptyFolder(into);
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
      await backUpTeam(dataFolder, target, store, (id, copy) =>
        copy(join(dataFolder, "workspaces", id)),
      );
    } finally {
      store.close();
    }
  } finally {
    await releaseLock();
  }
}
