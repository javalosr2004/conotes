import { parseMarkdown } from "@conotes/core";
import { measure } from "./measure";
import { samplePage } from "./samplePage";

export function benchParse(): void {
  for (const blocks of [100, 1000]) {
    const page = samplePage(blocks);
    measure(`parse.hot: parseMarkdown, ${String(blocks)} blocks`, () =>
      parseMarkdown(page),
    );
  }
}
