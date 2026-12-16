import { parseMarkdown, serializeDoc, writeMarkdown } from "@conotes/core";
import { measure } from "./measure";
import { samplePage } from "./samplePage";

export function benchSerialize(): void {
  for (const blocks of [100, 1000]) {
    const source = parseMarkdown(samplePage(blocks));
    measure(`serialize.hot: canonical form, ${String(blocks)} blocks`, () =>
      serializeDoc(source.doc),
    );
    measure(`serialize.hot: unchanged write, ${String(blocks)} blocks`, () =>
      writeMarkdown(source, source.doc),
    );
  }
}
