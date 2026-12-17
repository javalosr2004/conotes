import type { WorkspaceAccess } from "../access/workspaceAccess";
import type { StateFiles } from "../disk/stateFiles";
import type { WrittenStore } from "../sync/writtenStore";
import type { FileCache, Tree } from "../workspace/scanTree";
import { MirrorFeed } from "./mirrorFeed";
import type { MirrorOwner } from "./mirrorFeed";
import type { MirrorIndex } from "./mirrorIndex";
import { MirrorWrites } from "./mirrorWrites";

export interface HostParts {
  folder: string;
  index: MirrorIndex;
  state: StateFiles;
  written: WrittenStore;
  cache: FileCache;
  access: WorkspaceAccess;
  tree: () => Tree;
  chatsRunOn: (mirror: MirrorOwner) => ReadonlySet<string>;
  wrote: (path: string, content: string | null) => void;
  rescan: () => Promise<void>;
}

export function hostMirrors(host: HostParts): {
  feed: MirrorFeed;
  writes: MirrorWrites;
} {
  const feed = new MirrorFeed({
    folder: host.folder,
    index: host.index,
    treeFiles: () =>
      host
        .tree()
        .items.flatMap((item) =>
          host.cache.has(item.entry.path) || item.entry.kind !== "page"
            ? [item.entry.path]
            : [],
        ),
    mayRead: (userId, path) => host.access.roleAt(userId, path) !== null,
    mayReadPage: (userId, pageId) =>
      host.access.roleOn(userId, pageId) !== null,
    chatsRunOn: host.chatsRunOn,
    versionOf: (path, sha256) => {
      const pageId = host.tree().byPath.get(path)?.entry.id ?? null;
      const entry = pageId === null ? undefined : host.written.get(pageId);
      return entry?.hash === sha256 ? entry.version : null;
    },
  });
  host.state.onWrite(() => {
    feed.refreshSoon();
  });
  const writes = new MirrorWrites({
    folder: host.folder,
    pause: host.state.pause,
    feed,
    wrote: host.wrote,
    rescan: host.rescan,
    roleAt: (userId, path) => host.access.roleAt(userId, path),
  });
  return { feed, writes };
}
