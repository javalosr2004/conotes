import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { workspaceFileSchema, workspaceFormatVersion } from "@conotes/protocol";
import type { WorkspaceFile } from "@conotes/protocol";
import { stateFolderName } from "@conotes/core";
import { readTextOrNull } from "../disk/files";

const serverOwned = [
  "log/",
  "history/",
  "chats/",
  "scratch/",
  "trash/",
  "tmp/",
  "written.json",
  "favorites.json",
  "lock",
  "key",
];

export function statePath(folder: string, ...parts: string[]): string {
  return join(folder, stateFolderName, ...parts);
}

export async function prepareWorkspaceFolder(
  folder: string,
): Promise<WorkspaceFile> {
  await mkdir(statePath(folder), { recursive: true });
  const gitignore = `${serverOwned.join("\n")}\n`;
  if ((await readTextOrNull(statePath(folder, ".gitignore"))) !== gitignore) {
    await writeFile(statePath(folder, ".gitignore"), gitignore);
  }
  const existing = await readTextOrNull(statePath(folder, "workspace.json"));
  if (existing !== null) {
    return workspaceFileSchema.parse(JSON.parse(existing));
  }
  const created: WorkspaceFile = {
    id: randomUUID(),
    name: basename(folder).trim() || "Workspace",
    formatVersion: workspaceFormatVersion,
  };
  await writeFile(
    statePath(folder, "workspace.json"),
    `${JSON.stringify(created, null, 2)}\n`,
    { flag: "wx" },
  );
  return created;
}
