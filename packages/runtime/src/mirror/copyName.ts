import { access } from "node:fs/promises";
import { join, posix } from "node:path";

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

export async function copyName(folder: string, path: string): Promise<string> {
  const extension = posix.extname(path);
  const stem = path.slice(0, path.length - extension.length);
  for (let count = 1; ; count += 1) {
    const label = count === 1 ? "conflict" : `conflict ${String(count)}`;
    const candidate = `${stem} (${label})${extension}`;
    if (!(await exists(join(folder, candidate)))) return candidate;
  }
}
