import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Store } from "../store/store";

export function workspaceFolder(
  dataFolder: string,
  workspaceId: string,
): string {
  return join(dataFolder, "workspaces", workspaceId);
}

async function exists(folder: string): Promise<boolean> {
  try {
    await readdir(folder);
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

export async function noteWorkspaceFolders(
  store: Store,
  dataFolder: string,
): Promise<void> {
  for (const { id } of store.workspaces.all()) {
    if (await exists(workspaceFolder(dataFolder, id))) {
      store.workspaces.markFolderMade(id);
    }
  }
}

export async function makeWorkspaceFolder(
  store: Store,
  dataFolder: string,
  workspaceId: string,
  welcomePage: string,
): Promise<void> {
  const folder = workspaceFolder(dataFolder, workspaceId);
  await mkdir(folder, { mode: 0o700 });
  await writeFile(join(folder, "Welcome.md"), welcomePage, {
    flag: "wx",
    mode: 0o600,
  });
  store.workspaces.markFolderMade(workspaceId);
}

export async function existingWorkspaceFolder(
  store: Store,
  dataFolder: string,
  workspaceId: string,
): Promise<string | null> {
  const folder = workspaceFolder(dataFolder, workspaceId);
  if (await exists(folder)) return folder;
  if (store.workspaces.folderMade(workspaceId)) {
    throw new Error(
      `Workspace ${workspaceId} is in conotes.db but its folder ${folder} is missing; restore that folder before opening it`,
    );
  }
  return null;
}

export async function workspacesWithJobs(
  store: Store,
  dataFolder: string,
): Promise<string[]> {
  const found: string[] = [];
  for (const { id } of store.workspaces.all()) {
    const jobs = join(workspaceFolder(dataFolder, id), ".conotes", "jobs");
    const names = await readdir(jobs).catch(() => []);
    if (names.some((name) => name.endsWith(".md"))) found.push(id);
  }
  return found;
}
