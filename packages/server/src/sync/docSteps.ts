import { diffBlocks } from "@conotes/core";
import { Fragment, Slice } from "prosemirror-model";
import type { Node } from "prosemirror-model";
import { ReplaceStep, Transform } from "prosemirror-transform";
import type { Step } from "prosemirror-transform";

function blocksOf(doc: Node): Node[] {
  const blocks: Node[] = [];
  doc.forEach((block) => blocks.push(block));
  return blocks;
}

function blockStarts(doc: Node): number[] {
  const starts: number[] = [];
  doc.forEach((_block, offset) => starts.push(offset));
  starts.push(doc.content.size);
  return starts;
}

export function stepsBetween(from: Node, to: Node): Step[] {
  const target = blocksOf(to);
  const hunks = diffBlocks(blocksOf(from), target, (a, b) => a.eq(b));
  const starts = blockStarts(from);
  const transform = new Transform(from);
  for (const hunk of hunks.toReversed()) {
    const slice = new Slice(
      Fragment.from(target.slice(hunk.otherFrom, hunk.otherTo)),
      0,
      0,
    );
    const step = new ReplaceStep(
      starts[hunk.baseFrom] ?? 0,
      starts[hunk.baseTo] ?? 0,
      slice,
    );
    if (transform.maybeStep(step).failed !== null) {
      return [
        new ReplaceStep(0, from.content.size, new Slice(to.content, 0, 0)),
      ];
    }
  }
  return transform.steps;
}
