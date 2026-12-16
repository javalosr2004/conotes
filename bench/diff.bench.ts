import { diffBlocks } from "@conotes/core";
import { measure } from "./measure";

export const sizes = [1000, 5000];

export function sameText(a: string, b: string): boolean {
  return a === b;
}

export function blockList(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `block ${String(index)}`);
}

export function editedCopy(base: readonly string[], every: number): string[] {
  return base.flatMap((block, index) =>
    index % every === 0 ? [`${block} edited`, "new"] : [block],
  );
}

export function benchDiff(): void {
  for (const blocks of sizes) {
    const base = blockList(blocks);
    const other = editedCopy(base, 50);
    measure(`diff.hot: diffBlocks, ${String(blocks)} blocks`, () =>
      diffBlocks(base, other, sameText),
    );
  }
}
