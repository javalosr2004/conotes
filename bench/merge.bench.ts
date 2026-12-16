import { mergeBlocks } from "@conotes/core";
import { blockList, editedCopy, sameText, sizes } from "./diff.bench";
import { measure } from "./measure";

export function benchMerge(): void {
  for (const blocks of sizes) {
    const base = blockList(blocks);
    const ours = editedCopy(base, 40);
    const theirs = editedCopy(base, 70);
    measure(`merge.hot: mergeBlocks, ${String(blocks)} blocks`, () =>
      mergeBlocks(base, ours, theirs, sameText),
    );
  }
}
