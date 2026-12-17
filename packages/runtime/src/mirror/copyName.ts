import { access } from "node:fs/promises";
import { join } from "node:path";
import { conflictName } from "@conotes/core";

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

export async function copyName(folder: string, path: string): Promise<string> {
  for (let count = 1; ; count += 1) {
    const candidate = conflictName(path, count);
    if (!(await exists(join(folder, candidate)))) return candidate;
  }
}
