import { isMarkdownName, readPage } from "@conotes/core";
import type { Node } from "prosemirror-model";
import { cachedText } from "../workspace/scanTree";
import type { FileCache, Tree } from "../workspace/scanTree";
import type { SearchablePage } from "./searchPages";

export class PageTexts {
  private readonly texts = new Map<string, { source: string; text: string }>();

  constructor(
    private readonly folder: string,
    private readonly cache: FileCache,
    private readonly liveDoc: (pageId: string) => Node | null,
  ) {}

  async searchable(tree: Tree): Promise<SearchablePage[]> {
    const pages: SearchablePage[] = [];
    for (const item of tree.items) {
      const pageId = item.entry.id;
      if (item.entry.kind !== "page" || pageId === null) continue;
      const live = this.liveDoc(pageId);
      const path = item.entry.path;
      let text = "";
      if (live !== null) {
        text = live.textBetween(0, live.content.size, "\n", " ");
      } else if (isMarkdownName(path)) {
        const file = await cachedText(this.folder, path, this.cache).catch(
          () => null,
        );
        text = file === null ? "" : this.plainText(path, file.text);
      }
      pages.push({ path, pageId, title: item.entry.title, text });
    }
    for (const path of this.texts.keys()) {
      if (!tree.byPath.has(path)) this.texts.delete(path);
    }
    return pages;
  }

  private plainText(path: string, source: string): string {
    const known = this.texts.get(path);
    if (known?.source === source) return known.text;
    const doc = readPage(source).markdown.doc;
    const text = doc.textBetween(0, doc.content.size, "\n", " ");
    this.texts.set(path, { source, text });
    return text;
  }
}
