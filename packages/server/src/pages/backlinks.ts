import {
  isMarkdownName,
  readPage,
  withoutMarkdownExtension,
  wikiTarget,
} from "@conotes/core";
import type { Node } from "prosemirror-model";
import type { WorkspaceAccess } from "../access/workspaceAccess";
import { pageFilePath } from "../workspace/scanTree";
import type { Tree } from "../workspace/scanTree";
import type { Listener, Tabs } from "../workspace/tabs";
import { pageLinkReferences, resolveLinkSpots, linkPaths } from "./links";
import type { LinkSpot } from "./links";
import type { OperationsContext } from "./pageOperations";

interface Link {
  target: string;
  targetId: string | null;
  snippet: string;
}

interface Source {
  read: Node | string;
  links: Link[];
  references: LinkSpot[];
  file: string;
  tree: Tree;
}

export interface LinkedPage {
  pageId: string;
  path: string;
  title: string;
  snippet: string;
}

const parseBudgetMs = 40;

type Pages = Pick<OperationsContext, "tree" | "cache" | "pages">;

function pageIdAt(tree: Tree, target: string): string | null {
  const item =
    tree.byPath.get(target) ??
    tree.byPath.get(withoutMarkdownExtension(target));
  return item?.entry.kind === "page" ? item.entry.id : null;
}

export class Backlinks {
  private readonly sources = new Map<string, Source>();
  private readonly targets = new Map<string, Set<string>>();
  private resume: NodeJS.Timeout | null = null;

  constructor(
    private readonly workspace: Pages,
    private readonly tabs: Tabs,
    private readonly access: WorkspaceAccess,
  ) {}

  saved(page: { id: string; path: string; doc: Node }): void {
    const changed = new Set<string>();
    if (this.workspace.tree().byId.has(page.id)) {
      this.read(page.id, page.doc, page.path, changed);
    }
    this.announce(changed);
  }

  sync(): void {
    const tree = this.workspace.tree();
    const changed = new Set<string>();
    const until = performance.now() + parseBudgetMs;
    let unread = false;
    for (const sourceId of [...this.sources.keys()]) {
      if (!tree.byId.has(sourceId)) this.replace(sourceId, null, changed);
    }
    for (const item of tree.items) {
      const { id, path } = item.entry;
      if (id === null || item.entry.kind !== "page" || !isMarkdownName(path)) {
        continue;
      }
      const read =
        this.workspace.pages.liveDoc(id) ??
        this.workspace.cache.get(path)?.text;
      const source = this.sources.get(id);
      if (
        read === undefined ||
        (source?.read === read && source.tree === tree && source.file === path)
      )
        continue;
      if (
        source?.read !== read &&
        typeof read === "string" &&
        performance.now() > until
      ) {
        unread = true;
        continue;
      }
      this.read(id, read, path, changed);
    }
    this.announce(changed);
    if (unread) {
      this.resume ??= setTimeout(() => {
        this.resume = null;
        this.sync();
      }, parseBudgetMs).unref();
    }
  }

  linkedFrom(userId: string, pageId: string): LinkedPage[] {
    const tree = this.workspace.tree();
    const linked: LinkedPage[] = [];
    for (const sourceId of this.targets.get(pageId) ?? []) {
      const item = tree.byId.get(sourceId);
      const links = this.sources.get(sourceId)?.links ?? [];
      if (
        item === undefined ||
        sourceId === pageId ||
        this.access.roleOn(userId, sourceId) === null
      ) {
        continue;
      }
      const toPage = links.filter((link) => link.targetId === pageId);
      linked.push({
        pageId: sourceId,
        path: pageFilePath(item.entry.path),
        title: item.entry.title,
        snippet:
          toPage.find((link) => link.snippet !== "")?.snippet ??
          toPage[0]?.snippet ??
          "",
      });
    }
    return linked.sort(
      (a, b) => a.title.localeCompare(b.title) || a.path.localeCompare(b.path),
    );
  }

  sendTo(listener: Listener, pageId: string): void {
    listener.send({
      v: 1,
      type: "page.links",
      pageId,
      links: this.linkedFrom(listener.userId, pageId).map(
        ({ pageId: from, snippet }) => ({ pageId: from, snippet }),
      ),
    });
  }

  resend(listeners: Iterable<Listener>): void {
    for (const listener of listeners) {
      for (const pageId of this.tabs.pagesOf(listener) ?? []) {
        this.sendTo(listener, pageId);
      }
    }
  }

  private announce(changed: ReadonlySet<string>): void {
    if (changed.size === 0) return;
    for (const listener of this.tabs.all()) {
      for (const pageId of this.tabs.pagesOf(listener) ?? []) {
        if (changed.has(pageId)) this.sendTo(listener, pageId);
      }
    }
  }

  private read(
    sourceId: string,
    read: Node | string,
    file: string,
    changed: Set<string>,
  ): void {
    const tree = this.workspace.tree();
    const previous = this.sources.get(sourceId);
    if (
      previous?.read === read &&
      previous.tree === tree &&
      previous.file === file
    )
      return;
    let references: LinkSpot[];
    if (previous?.read === read) {
      references = previous.references;
    } else {
      const doc =
        typeof read !== "string"
          ? read
          : /\.md|\[\[/i.test(read)
            ? readPage(read).markdown.doc
            : null;
      references = doc === null ? [] : pageLinkReferences(doc);
    }
    const wiki = references.some(({ target }) => wikiTarget(target) !== null);
    const resolved =
      previous?.read === read && previous.file === file && !wiki
        ? previous.links
        : resolveLinkSpots(references, file, wiki ? linkPaths(tree) : []);
    const links = resolved.map(({ target, snippet }) => ({
      target,
      targetId: pageIdAt(tree, target),
      snippet,
    }));
    this.replace(sourceId, { read, links, references, file, tree }, changed);
  }

  private replace(
    sourceId: string,
    next: Source | null,
    changed: Set<string>,
  ): void {
    const before = this.sources.get(sourceId)?.links ?? [];
    const after = next?.links ?? [];
    if (next === null) this.sources.delete(sourceId);
    else this.sources.set(sourceId, next);
    const key = (links: readonly Link[]): string =>
      JSON.stringify(links.map((link) => [link.targetId, link.snippet]));
    if (key(before) === key(after)) return;
    const kept = new Set(after.map((link) => link.targetId));
    for (const { targetId } of before) {
      if (targetId === null) continue;
      changed.add(targetId);
      if (kept.has(targetId)) continue;
      const sources = this.targets.get(targetId);
      sources?.delete(sourceId);
      if (sources?.size === 0) this.targets.delete(targetId);
    }
    for (const { targetId } of after) {
      if (targetId === null) continue;
      changed.add(targetId);
      const sources = this.targets.get(targetId) ?? new Set<string>();
      this.targets.set(targetId, sources.add(sourceId));
    }
  }
}
