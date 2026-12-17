import type { StateFiles } from "../disk/stateFiles";
import { readThreads, threadPageIds } from "../comments/threadFiles";

export interface LatestComment {
  at: string;
  by: string | null;
}

export async function latestComments(
  state: StateFiles,
): Promise<Map<string, LatestComment>> {
  const latest = new Map<string, LatestComment>();
  for (const pageId of await threadPageIds(state)) {
    for (const thread of await readThreads(state, pageId)) {
      for (const comment of thread.comments) {
        const known = latest.get(pageId);
        if (known !== undefined && known.at >= comment.createdAt) continue;
        latest.set(pageId, {
          at: comment.createdAt,
          by: comment.author.kind === "person" ? comment.author.userId : null,
        });
      }
    }
  }
  return latest;
}
