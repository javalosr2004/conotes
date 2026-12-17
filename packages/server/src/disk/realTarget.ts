import { realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { isStatePath } from "@conotes/core";

export const stateRefusal =
  "CoNotes keeps its own files in .conotes; write somewhere else";

export type RealTarget =
  | { kind: "file"; absolute: string }
  | { kind: "state"; inside: string }
  | { kind: "outside" };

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
  const inside = relative(await realpath(folder), absolute);
  if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) {
    return { kind: "outside" };
  }
  const posix = inside.split(sep).join("/");
  if (isStatePath(path) || isStatePath(posix)) {
    return { kind: "state", inside: posix.split("/").slice(1).join("/") };
  }
  return { kind: "file", absolute };
}

export function targetRefusal(path: string, target: RealTarget): string | null {
  if (target.kind === "outside") return `${path} is outside the workspace`;
  return target.kind === "state" ? stateRefusal : null;
}

export async function writableFile(
  folder: string,
  path: string,
): Promise<string> {
  const target = await realTarget(folder, path);
  if (target.kind === "file") return target.absolute;
  throw new Error(targetRefusal(path, target) ?? stateRefusal);
}
