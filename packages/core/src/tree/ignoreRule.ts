import ignore from "ignore";

export type IgnoreRule = (path: string, isFolder: boolean) => boolean;

export const ignoreFileNames = [".gitignore", ".conotesignore"] as const;

export function ignoreRule(ignoreFiles: readonly string[]): IgnoreRule {
  const rules = ignore();
  for (const text of ignoreFiles) rules.add(text);
  return (path, isFolder) =>
    path.split("/").some((part) => part.startsWith(".")) ||
    rules.ignores(isFolder ? `${path}/` : path);
}
