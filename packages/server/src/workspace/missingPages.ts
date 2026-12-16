import { keepItems } from "./scanTree";
import type { Tree, TreeItem } from "./scanTree";

export class MissingPages {
  private readonly items = new Map<string, TreeItem>();

  constructor(
    private readonly graceMs: number,
    private readonly expired: (pageId: string) => void,
  ) {}

  heldPaths(): Map<string, string> {
    return new Map(
      [...this.items].map(([pageId, item]) => [item.entry.path, pageId]),
    );
  }

  hold(before: Tree, scanned: Tree, livePageIds: readonly string[]): Tree {
    for (const pageId of this.items.keys()) {
      if (scanned.byId.has(pageId)) this.items.delete(pageId);
    }
    for (const pageId of livePageIds) {
      const item = before.byId.get(pageId);
      if (item === undefined || scanned.byId.has(pageId)) continue;
      if (this.items.has(pageId)) continue;
      this.items.set(pageId, item);
      setTimeout(() => {
        this.expired(pageId);
      }, this.graceMs).unref();
    }
    return keepItems(scanned, [...this.items.values()]);
  }

  take(pageId: string): TreeItem | undefined {
    const item = this.items.get(pageId);
    this.items.delete(pageId);
    return item;
  }
}
