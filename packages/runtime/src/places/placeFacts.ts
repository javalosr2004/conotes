import { readFile, stat } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import type { Place, PlaceLabel, PlaceView } from "@conotes/protocol";

async function textOrNull(path: string): Promise<string | null> {
  return readFile(path, "utf8").catch(() => null);
}

async function gitFolderOf(folder: string): Promise<string | null> {
  const dotGit = join(folder, ".git");
  const found = await stat(dotGit).catch(() => null);
  if (found === null) return null;
  if (found.isDirectory()) return dotGit;
  const pointer = /^gitdir: (.+)$/m.exec((await textOrNull(dotGit)) ?? "");
  const target = pointer?.[1]?.trim();
  if (target === undefined || target === "") return null;
  return isAbsolute(target) ? target : resolve(folder, target);
}

export async function branchOf(folder: string): Promise<string | null> {
  const gitFolder = await gitFolderOf(folder);
  if (gitFolder === null) return null;
  const head = ((await textOrNull(join(gitFolder, "HEAD"))) ?? "").trim();
  const branch = /^ref: refs\/heads\/(.+)$/.exec(head)?.[1];
  if (branch !== undefined) return branch.slice(0, 255);
  return /^[0-9a-f]{40,64}$/.test(head) ? head.slice(0, 7) : null;
}

export async function viewOf(place: Place): Promise<PlaceView> {
  const found = await stat(place.path).catch(() => null);
  const present =
    found !== null &&
    (place.kind === "folder" ? found.isDirectory() : found.isFile());
  return {
    ...place,
    branch:
      present && place.kind === "folder" ? await branchOf(place.path) : null,
    missing: !present,
  };
}

export function labelOf(view: PlaceView): PlaceLabel {
  const parts = view.path.split(/[/\\]/).filter((part) => part !== "");
  return {
    kind: view.kind,
    name: parts.at(-1) ?? "Disk",
    branch: view.branch,
    missing: view.missing,
  };
}
