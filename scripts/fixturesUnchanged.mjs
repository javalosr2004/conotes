import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const fixtureFolders = [join(root, "e2e", "fixtures")];

export function fingerprints(folders) {
  const found = new Map();
  const visit = (folder) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) visit(path);
      else {
        const hash = entry.isFile()
          ? createHash("sha256").update(readFileSync(path)).digest("hex")
          : entry.isSymbolicLink()
            ? "link"
            : "other";
        found.set(relative(root, path), hash);
      }
    }
  };
  for (const folder of folders) visit(folder);
  return found;
}

export function changedFiles(before, after) {
  const names = new Set([...before.keys(), ...after.keys()]);
  return [...names]
    .filter((name) => before.get(name) !== after.get(name))
    .sort();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  const before = fingerprints(fixtureFolders);
  const result = spawnSync(command, args, { stdio: "inherit" });
  const changed = changedFiles(before, fingerprints(fixtureFolders));
  if (changed.length > 0) {
    console.error(
      `These fixture files changed while the run worked on them, but runs must only ever use copies:\n${changed.map((name) => `  ${name}`).join("\n")}`,
    );
  }
  process.exitCode = changed.length > 0 ? 1 : (result.status ?? 1);
}
