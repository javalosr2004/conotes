import type { TreeEntry } from "@conotes/protocol";
import { entryById } from "../workspace/pageTree";
import type { TreeSource } from "../workspace/pageTree";

export interface FindItem {
  path: string;
  pageId: string | null;
  title: string;
  snippet: string;
}

const limit = 8;

export function suggestions(
  tree: TreeSource,
  recent: readonly string[],
  rootPages: readonly TreeEntry[],
): FindItem[] {
  const recentEntries = recent.flatMap((id) => entryById(tree, id) ?? []);
  const seen = new Set<string>();
  return [...recentEntries, ...rootPages]
    .filter((entry) => {
      if (seen.has(entry.path)) return false;
      seen.add(entry.path);
      return true;
    })
    .slice(0, limit)
    .map((entry) => ({
      path: entry.path,
      pageId: entry.id,
      title: entry.title,
      snippet: "",
    }));
}
