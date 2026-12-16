import { realpath } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { isStatePath } from "@conotes/core";

async function resolvedPath(folder: string, path: string): Promise<string> {
  const root = await realpath(folder);
  const rest: string[] = [];
  let probe = join(folder, path);
  for (;;) {
    try {
      return relative(root, join(await realpath(probe), ...rest));
    } catch {
      const parent = dirname(probe);
      if (parent === probe) return path;
      rest.unshift(basename(probe));
      probe = parent;
    }
  }
}

export async function writesState(
  folder: string,
  path: string,
): Promise<boolean> {
  return isStatePath(path) || isStatePath(await resolvedPath(folder, path));
}
