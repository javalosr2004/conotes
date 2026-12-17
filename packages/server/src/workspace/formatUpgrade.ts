import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { showArtifactsInline } from "@conotes/core";
import { writeAtomically } from "../disk/files";

async function markdownPages(folder: string): Promise<string[]> {
  const entries = await readdir(folder, {
    recursive: true,
    withFileTypes: true,
  });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) =>
      relative(folder, path)
        .split(sep)
        .every((part) => !part.startsWith(".") && part !== "node_modules"),
    );
}

export async function upgradeWorkspaceFormat(
  folder: string,
  scratchFolder: string,
  from: number,
): Promise<void> {
  if (from >= 2) return;
  for (const path of await markdownPages(folder)) {
    const upgraded = showArtifactsInline(await readFile(path, "utf8"));
    if (upgraded !== null) await writeAtomically(scratchFolder, path, upgraded);
  }
}
