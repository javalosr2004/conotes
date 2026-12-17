import type { ServerMessage } from "@conotes/protocol";
import type { WorkspaceAccess } from "../access/workspaceAccess";
import type { Backlinks } from "../pages/backlinks";
import type { LivePages } from "../sync/livePages";
import type { Presence } from "./presence";
import { RequestError } from "./requestError";
import type { Tree } from "./scanTree";
import type { Listener, Tabs } from "./tabs";

const maxPagesPerTab = 32;

export interface OpenPagesContext {
  tabs: Tabs;
  pages: LivePages;
  presence: Presence;
  access: WorkspaceAccess;
  tree: () => Tree;
  links: () => Backlinks;
  opened: (listener: Listener, pageId: string) => Promise<void>;
  broadcast: (message: ServerMessage) => void;
}

export class OpenPages {
  constructor(private readonly context: OpenPagesContext) {}

  async open(
    listener: Listener,
    pageId: string,
    version: number | undefined,
  ): Promise<void> {
    const { tabs, pages } = this.context;
    const open = tabs.pagesOf(listener);
    if (
      open !== undefined &&
      !open.has(pageId) &&
      open.size >= maxPagesPerTab
    ) {
      throw new RequestError("too-large", "This tab has too many pages open");
    }
    open?.add(pageId);
    await pages.subscribe(listener, pageId, version);
    if (tabs.pagesOf(listener)?.has(pageId) !== true) {
      await pages.unsubscribe(listener, pageId);
      return;
    }
    this.context.links().sendTo(listener, pageId);
    await this.context.opened(listener, pageId);
  }

  async close(listener: Listener, pageId: string): Promise<void> {
    this.context.tabs.pagesOf(listener)?.delete(pageId);
    for (const changed of this.context.presence.remove(
      listener.clientId,
      pageId,
    )) {
      this.context.broadcast(changed);
    }
    await this.context.pages.unsubscribe(listener, pageId);
  }

  async leave(listener: Listener): Promise<void> {
    const pageIds = this.context.tabs.remove(listener);
    for (const message of this.context.presence.remove(listener.clientId)) {
      this.context.broadcast(message);
    }
    await Promise.all(
      [...pageIds].map((pageId) =>
        this.context.pages.unsubscribe(listener, pageId),
      ),
    );
  }

  dropUnreadable(listeners: Iterable<Listener>, titles: Tree): void {
    const { tabs, access } = this.context;
    const tree = this.context.tree();
    for (const listener of [...listeners]) {
      for (const pageId of [...(tabs.pagesOf(listener) ?? [])]) {
        if (
          !tree.byId.has(pageId) ||
          access.roleOn(listener.userId, pageId) !== null
        ) {
          continue;
        }
        this.close(listener, pageId).catch((error: unknown) => {
          console.error(
            "Could not close a page that is no longer shared",
            error,
          );
        });
        listener.send({
          v: 1,
          type: "page.gone",
          pageId,
          title: titles.byId.get(pageId)?.entry.title ?? "",
          reason: "unshared",
          keptInTrash: false,
        });
      }
    }
  }
}
