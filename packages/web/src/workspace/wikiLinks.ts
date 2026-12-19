import { resolveWikiLink, wikiTarget } from "@conotes/core";
import type { TreeEntry } from "@conotes/protocol";
import { openEntry } from "./actions";
import type { Workspace } from "./workspace";
import { withNotice } from "./workspaceUi";

const pathCache = new WeakMap<ReadonlyMap<string, TreeEntry>, string[]>();

export function wikiPaths(
  entries: ReadonlyMap<string, TreeEntry>,
): readonly string[] {
  const cached = pathCache.get(entries);
  if (cached) return cached;
  const paths = [...entries.keys()];
  pathCache.set(entries, paths);
  return paths;
}

export function wikiEntry(
  workspace: Workspace,
  from: string,
  target: string,
): TreeEntry | undefined {
  const entries = workspace.state.get().entries;
  const path = resolveWikiLink(from, target, wikiPaths(entries));
  return path === undefined ? undefined : entries.get(path);
}

export function openWikiLink(
  workspace: Workspace,
  from: string,
  href: string,
): boolean {
  const target = wikiTarget(href);
  if (target === null) return false;
  const entry = wikiEntry(workspace, from, target);
  if (entry === undefined) {
    workspace.ui.update((ui) =>
      withNotice(ui, {
        title: "Link unavailable",
        detail: `Couldn’t find “${target}” in this workspace.`,
      }),
    );
    return true;
  }
  const heading = target.split("#").at(1)?.trim();
  const pageId = entry.id;
  if (pageId !== null && heading) {
    workspace.ui.update((ui) => ({ ...ui, jump: { pageId, heading } }));
  }
  openEntry(workspace, entry);
  return true;
}
