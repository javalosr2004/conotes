import { realpath } from "node:fs/promises";
import { join, relative } from "node:path";
import { isStatePath } from "@conotes/core";
import { realOf } from "./pathRoots";

export async function writesState(
  folder: string,
  path: string,
): Promise<boolean> {
  if (isStatePath(path)) return true;
  const real = await realOf(join(folder, path));
  return real === null || isStatePath(relative(await realpath(folder), real));
}
