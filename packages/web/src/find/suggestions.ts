import type { TreeEntry } from "@conotes/protocol";
import type { FindResult } from "../connection/localMessages";
import { entryById } from "../workspace/pageTree";
import type { TreeSource } from "../workspace/pageTree";

const limit = 8;

export function suggestions(
  tree: TreeSource,
  recent: readonly string[],
  rootPages: readonly TreeEntry[],
): FindResult[] {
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
      excerpt: "",
      matches: [],
    }));
}
