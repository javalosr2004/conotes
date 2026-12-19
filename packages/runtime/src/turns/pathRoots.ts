import { lstat, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { stateFolderName } from "@conotes/core";
import { canRunCommands } from "../folders/commandFiles";
import { expandsInShell, workspacePath } from "./toolCalls";
import type { ToolState } from "./toolCalls";

export interface Roots {
  workspace: string;
  places: readonly string[];
  conotes: string;
}

export interface Found {
  root: string;
  place: boolean;
  rel: string;
  real: string;
  realRoot: string;
}

export async function realOf(path: string): Promise<string | null> {
  const rest: string[] = [];
  let probe = path;
  for (;;) {
    const real = await realpath(probe).catch(() => null);
    if (real !== null) return join(real, ...rest);
    if ((await lstat(probe).catch(() => null)) !== null) return null;
    const parent = dirname(probe);
    if (parent === probe) return null;
    rest.unshift(basename(probe));
    probe = parent;
  }
}

export function within(root: string, path: string): string | null {
  const rel = relative(root, path);
  return rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)
    ? null
    : rel;
}

export function hasDotSegment(path: string): boolean {
  return path.split(/[\\/]/).some((part) => part.startsWith("."));
}

function hasStateSegment(rel: string): boolean {
  return rel
    .split(/[\\/]/)
    .some((part) => part.normalize("NFC").toLowerCase() === stateFolderName);
}

async function inTeamData(root: string, path: string): Promise<boolean> {
  let dir = dirname(path);
  for (;;) {
    const found = await Promise.all(
      ["conotes.db", "workspaces"].map((name) =>
        lstat(join(dir, name)).catch(() => null),
      ),
    );
    if (found[0]?.isFile() && found[1]?.isDirectory()) return true;
    if (dir === root) return false;
    const parent = dirname(dir);
    if (parent === dir || within(root, parent) === null) return false;
    dir = parent;
  }
}

export async function rootOf(
  roots: Roots,
  path: string,
): Promise<Found | null> {
  if (expandsInShell(path) || !isAbsolute(path)) return null;
  const real = await realOf(path);
  if (real === null) return null;
  const conotes = (await realOf(roots.conotes)) ?? roots.conotes;
  const all = [roots.workspace, ...roots.places];
  for (const [index, root] of all.entries()) {
    const realRoot = await realpath(root).catch(() => null);
    const rel = realRoot === null ? null : within(realRoot, real);
    if (realRoot === null || rel === null) continue;
    const place = index > 0;
    if (!place && rel === "") continue;
    if (
      place &&
      (within(conotes, real) !== null ||
        hasStateSegment(rel) ||
        (await inTeamData(realRoot, real)))
    ) {
      continue;
    }
    return { root, place, rel: rel.split(sep).join("/"), real, realRoot };
  }
  return null;
}

export function steersAgents(found: Found, path: string): boolean {
  return [found.rel, workspacePath(found.root, path) ?? ""].some(
    (inside) => hasDotSegment(inside) || canRunCommands(inside),
  );
}

export async function allInside(
  tool: ToolState,
  roots: Roots,
): Promise<boolean> {
  if (tool.overflow || tool.named.length === 0) return false;
  for (const path of tool.named) {
    const found = await rootOf(roots, path);
    if (found === null || steersAgents(found, path)) return false;
  }
  return true;
}
