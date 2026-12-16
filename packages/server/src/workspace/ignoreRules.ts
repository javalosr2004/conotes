import { join } from "node:path";
import ignore from "ignore";
import { readTextOrNull } from "../disk/files";

export type IgnoreRule = (path: string, isFolder: boolean) => boolean;

export async function loadIgnoreRule(folder: string): Promise<IgnoreRule> {
  const rules = ignore();
  for (const name of [".gitignore", ".conotesignore"]) {
    rules.add((await readTextOrNull(join(folder, name))) ?? "");
  }
  return (path, isFolder) =>
    path.split("/").some((part) => part.startsWith(".")) ||
    rules.ignores(isFolder ? `${path}/` : path);
}
