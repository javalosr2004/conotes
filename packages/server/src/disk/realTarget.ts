import { realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { isStatePath, stateFolderName } from "@conotes/core";
import {
  makeCheckedFolders,
  readCheckedText,
  removeCheckedFile,
  replaceCheckedFile,
} from "@conotes/disk";
import type { Scratch } from "@conotes/disk";
import { missingAsNull } from "./files";

export const stateRefusal =
  "CoNotes keeps its own files in .conotes; write somewhere else";

export interface FileTarget {
  kind: "file";
  absolute: string;
  root: string;
}

export type RealTarget =
  FileTarget | { kind: "state"; inside: string } | { kind: "outside" };

function isMissing(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    (error.code === "ENOENT" || error.code === "ENOTDIR")
  );
}

export async function realPath(path: string): Promise<string> {
  const rest: string[] = [];
  let probe = path;
  for (;;) {
    try {
      return join(await realpath(probe), ...rest);
    } catch (error) {
      const parent = dirname(probe);
      if (!isMissing(error) || parent === probe) throw error;
      rest.unshift(basename(probe));
      probe = parent;
    }
  }
}

export async function realTarget(
  folder: string,
  path: string,
): Promise<RealTarget> {
  const absolute = await realPath(join(folder, path));
  const root = await realpath(folder);
  const inside = relative(root, absolute);
  if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) {
    return { kind: "outside" };
  }
  const posix = inside.split(sep).join("/");
  if (isStatePath(path) || isStatePath(posix)) {
    return { kind: "state", inside: posix.split("/").slice(1).join("/") };
  }
  return { kind: "file", absolute, root };
}

export function targetRefusal(path: string, target: RealTarget): string | null {
  if (target.kind === "outside") return `${path} is outside the workspace`;
  return target.kind === "state" ? stateRefusal : null;
}

export async function writableFile(
  folder: string,
  path: string,
): Promise<FileTarget> {
  const target = await realTarget(folder, path);
  if (target.kind === "file") return target;
  throw new Error(targetRefusal(path, target) ?? stateRefusal);
}

export function readTarget(target: FileTarget): Promise<string | null> {
  return missingAsNull(readCheckedText(target.absolute));
}

export async function pageTarget(
  folder: string,
  path: string,
): Promise<FileTarget> {
  const root = await realpath(folder).catch(() => folder);
  return { kind: "file", absolute: join(root, path), root };
}

export function scratchOf(target: FileTarget): Scratch {
  return {
    root: target.root,
    folder: join(target.root, stateFolderName, "tmp"),
  };
}

export async function putFile(
  target: FileTarget,
  content: string | Buffer | null,
  replacing: () => void = () => undefined,
): Promise<void> {
  if (content === null) {
    replacing();
    await removeCheckedFile(target.absolute);
    return;
  }
  await makeCheckedFolders(target.root, dirname(target.absolute));
  await replaceCheckedFile(
    scratchOf(target),
    target.absolute,
    content,
    replacing,
  );
}
