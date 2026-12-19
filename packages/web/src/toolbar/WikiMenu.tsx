import {
  canEditAs,
  resolveWikiLink,
  withoutMarkdownExtension,
} from "@conotes/core";
import type { TreeEntry } from "@conotes/protocol";
import { useMemo } from "react";
import type { ReactElement } from "react";
import type { PickItem } from "../menus/PickList";
import { usePageEditor, usePageState } from "../page/PageEditorContext";
import {
  useEntryById,
  useWorkspace,
  useWorkspaceState,
} from "../workspace/WorkspaceContext";
import { wikiPaths } from "../workspace/wikiLinks";
import { nameOf } from "../workspace/pageTree";
import { EditorPicker } from "./EditorPicker";

interface Choice extends PickItem {
  target: string;
  create?: boolean;
}

function choices(
  entries: ReadonlyMap<string, TreeEntry>,
  from: string,
  query: string,
  canCreate: boolean,
): Choice[] {
  const search = query.trim().toLowerCase();
  const paths = wikiPaths(entries);
  const matches = [...entries.values()].filter(
    ({ path, title }) =>
      !/[#|[\]\\]/.test(path) &&
      (path.toLowerCase().includes(search) ||
        title.toLowerCase().includes(search)),
  );
  const rank = (entry: TreeEntry): number =>
    (entry.title.toLowerCase().startsWith(search) ? 0 : 2) +
    (entry.kind === "page" ? 0 : 1);
  matches.sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title));
  const items = matches.slice(0, 8).map<Choice>((entry) => {
    const path =
      entry.kind === "page" ? withoutMarkdownExtension(entry.path) : entry.path;
    const name = nameOf(path);
    const target =
      resolveWikiLink(from, name, paths) === entry.path
        ? name
        : resolveWikiLink(from, path, paths) === entry.path
          ? path
          : "/" + path;
    return {
      id: entry.path,
      label: entry.title,
      icon: entry.kind === "page" ? "page" : "file",
      target,
      ...(path === entry.title ? {} : { detail: path }),
    };
  });
  const title = withoutMarkdownExtension(query.trim());
  if (
    canCreate &&
    title !== "" &&
    !/^[.]|[.]$|[/\\:*?"<>|]/.test(title) &&
    !resolveWikiLink(from, title, paths)
  ) {
    items.push({
      id: "",
      label: `Create “${title}”`,
      icon: "plus",
      target: title,
      create: true,
    });
  }
  return items;
}

export function WikiMenu(): ReactElement | null {
  const workspace = useWorkspace();
  const { editor, session } = usePageEditor();
  const from = useEntryById(session.pageId)?.path ?? "";
  const query = usePageState((state) => state.snapshot?.wiki?.query ?? null);
  const entries = useWorkspaceState((state) => state.entries);
  const canCreate = useWorkspaceState((state) => canEditAs(state.access.role));
  const items = useMemo(
    () => (query === null ? [] : choices(entries, from, query, canCreate)),
    [entries, from, query, canCreate],
  );
  return (
    <EditorPicker
      query={query}
      items={items}
      label="Link to a page or file"
      empty="No matching pages or files"
      onPick={(item) => {
        if (editor.chooseWiki(item.target) && item.create === true) {
          workspace.client.send({
            type: "page.create",
            pageId: crypto.randomUUID(),
            parent: null,
            title: item.target,
          });
        }
      }}
    />
  );
}
