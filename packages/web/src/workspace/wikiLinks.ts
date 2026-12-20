import {
  canEditAs,
  instructionsName,
  isMarkdownName,
  resolveWikiLink,
  wikiPagePath,
  wikiTarget,
  withoutMarkdownExtension,
} from "@conotes/core";
import type { TreeEntry } from "@conotes/protocol";
import { folderOf, nameOf } from "./pageTree";
import { roleAtEntry, type WorkspaceState } from "./workspaceState";
import { openEntry, openPageById, setExpanded } from "./actions";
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

interface WikiPage {
  title: string;
  parent: string | null;
}

export function missingWikiPage(
  state: WorkspaceState,
  from: string,
  target: string,
): WikiPage | null {
  const path = wikiPagePath(from, target);
  if (!path || target.split("#")[0]?.includes("//")) return null;
  const name = nameOf(path);
  const title = withoutMarkdownExtension(name);
  if (
    !title ||
    title.length > 120 ||
    title !== title.trim() ||
    title.toUpperCase() === instructionsName ||
    /^[.]|[.]$|[/\\:*?"<>|\p{Cc}]/u.test(title) ||
    (!isMarkdownName(name) && /\.[a-z][a-z0-9]*$/i.test(name))
  )
    return null;
  const paths = wikiPaths(state.entries);
  if (resolveWikiLink(from, target, paths) !== undefined) return null;
  const folder = folderOf(path);
  if (isMarkdownName(folder)) return null;
  if (!folder)
    return canEditAs(state.access.role) ? { title, parent: null } : null;
  const parent = resolveWikiLink(from, "/" + folder, paths);
  const entry = parent && state.entries.get(parent);
  if (!entry || entry.kind !== "page" || !canEditAs(roleAtEntry(state, entry)))
    return null;
  return { title, parent: entry.path };
}

export function createWikiPage(
  workspace: Workspace,
  page: WikiPage,
  open: boolean,
): void {
  const pageId = crypto.randomUUID();
  workspace.client.send({ type: "page.create", pageId, ...page });
  if (open) {
    if (page.parent !== null) setExpanded(workspace, page.parent, true);
    openPageById(workspace, pageId);
  }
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
    const page = missingWikiPage(workspace.state.get(), from, target);
    if (page) {
      createWikiPage(workspace, page, true);
      return true;
    }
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
