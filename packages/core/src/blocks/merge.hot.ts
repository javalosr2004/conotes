import { diffBlocks } from "./diff.hot";
import type { Hunk, Same } from "./diff.hot";

export type MergeChunk<T> =
  | { kind: "clean"; blocks: T[] }
  | { kind: "conflict"; base: T[]; ours: T[]; theirs: T[] };

interface SidedHunk extends Hunk {
  side: "ours" | "theirs";
}

function touches(group: { from: number; to: number }, hunk: Hunk): boolean {
  return hunk.baseFrom === group.from || hunk.baseFrom < group.to;
}

function applySide<T>(
  base: readonly T[],
  other: readonly T[],
  hunks: readonly SidedHunk[],
  from: number,
  to: number,
): T[] {
  const out: T[] = [];
  let at = from;
  for (const hunk of hunks) {
    out.push(
      ...base.slice(at, hunk.baseFrom),
      ...other.slice(hunk.otherFrom, hunk.otherTo),
    );
    at = hunk.baseTo;
  }
  out.push(...base.slice(at, to));
  return out;
}

function sameList<T extends object | string>(
  a: readonly T[],
  b: readonly T[],
  same: Same<T>,
): boolean {
  return (
    a.length === b.length &&
    a.every((item, index) => {
      const other = b[index];
      return other !== undefined && same(item, other);
    })
  );
}

export function mergeBlocks<T extends object | string>(
  base: readonly T[],
  ours: readonly T[],
  theirs: readonly T[],
  same: Same<T>,
): MergeChunk<T>[] {
  const hunks: SidedHunk[] = [
    ...diffBlocks(base, ours, same).map((hunk): SidedHunk => ({
      ...hunk,
      side: "ours",
    })),
    ...diffBlocks(base, theirs, same).map((hunk): SidedHunk => ({
      ...hunk,
      side: "theirs",
    })),
  ].sort((a, b) => a.baseFrom - b.baseFrom || a.baseTo - b.baseTo);
  const chunks: MergeChunk<T>[] = [];
  const clean = (blocks: T[]): void => {
    if (blocks.length === 0) return;
    const last = chunks.at(-1);
    if (last?.kind === "clean") last.blocks.push(...blocks);
    else chunks.push({ kind: "clean", blocks });
  };
  const groups: { from: number; to: number; hunks: SidedHunk[] }[] = [];
  for (const hunk of hunks) {
    const group = groups.at(-1);
    if (group !== undefined && touches(group, hunk)) {
      group.to = Math.max(group.to, hunk.baseTo);
      group.hunks.push(hunk);
    } else {
      groups.push({ from: hunk.baseFrom, to: hunk.baseTo, hunks: [hunk] });
    }
  }
  let at = 0;
  for (const group of groups) {
    clean(base.slice(at, group.from));
    at = group.to;
    const oursHunks = group.hunks.filter((hunk) => hunk.side === "ours");
    const theirsHunks = group.hunks.filter((hunk) => hunk.side === "theirs");
    const oursBlocks = applySide(base, ours, oursHunks, group.from, group.to);
    const theirsBlocks = applySide(
      base,
      theirs,
      theirsHunks,
      group.from,
      group.to,
    );
    if (theirsHunks.length === 0 || sameList(oursBlocks, theirsBlocks, same))
      clean(oursBlocks);
    else if (oursHunks.length === 0) clean(theirsBlocks);
    else {
      chunks.push({
        kind: "conflict",
        base: base.slice(group.from, group.to),
        ours: oursBlocks,
        theirs: theirsBlocks,
      });
    }
  }
  clean(base.slice(at));
  return chunks;
}
