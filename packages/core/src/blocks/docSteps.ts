import { diffBlocks } from "./diff.hot";
import { Slice } from "prosemirror-model";
import type { Node } from "prosemirror-model";
import { ReplaceStep, Transform, replaceStep } from "prosemirror-transform";
import type { Step } from "prosemirror-transform";

interface Region {
  from: number;
  to: number;
  targetFrom: number;
  targetTo: number;
}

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

function changedPart(from: Node, to: Node, region: Region): Region | null {
  const old = from.content.cut(region.from, region.to);
  const next = to.content.cut(region.targetFrom, region.targetTo);
  const start = old.findDiffStart(next);
  const end = old.findDiffEnd(next);
  if (start === null || end === null) return null;
  let { a: oldEnd, b: newEnd } = end;
  if (oldEnd < start && old.size < next.size) {
    newEnd = start + (newEnd - oldEnd);
    oldEnd = start;
  } else if (newEnd < start) {
    oldEnd = start + (oldEnd - newEnd);
    newEnd = start;
  }
  return {
    from: region.from + start,
    to: region.from + oldEnd,
    targetFrom: region.targetFrom + start,
    targetTo: region.targetFrom + newEnd,
  };
}

function narrowStep(doc: Node, to: Node, region: Region): Step | null {
  const part = changedPart(doc, to, region);
  if (part === null) return null;
  return replaceStep(
    doc,
    part.from,
    part.to,
    to.slice(part.targetFrom, part.targetTo),
  );
}

export function stepsBetween(from: Node, to: Node): Step[] {
  const hunks = diffBlocks(blocksOf(from), blocksOf(to), (a, b) => a.eq(b));
  const starts = blockStarts(from);
  const targetStarts = blockStarts(to);
  const transform = new Transform(from);
  for (const hunk of hunks.toReversed()) {
    const region: Region = {
      from: starts[hunk.baseFrom] ?? 0,
      to: starts[hunk.baseTo] ?? 0,
      targetFrom: targetStarts[hunk.otherFrom] ?? 0,
      targetTo: targetStarts[hunk.otherTo] ?? 0,
    };
    const whole = new ReplaceStep(
      region.from,
      region.to,
      new Slice(to.content.cut(region.targetFrom, region.targetTo), 0, 0),
    );
    const wanted = whole.apply(transform.doc).doc;
    if (wanted === null) {
      return [
        new ReplaceStep(0, from.content.size, new Slice(to.content, 0, 0)),
      ];
    }
    const narrow = narrowStep(transform.doc, to, region);
    const exact = narrow?.apply(transform.doc).doc?.eq(wanted) === true;
    transform.step(exact && narrow !== null ? narrow : whole);
  }
  return transform.steps;
}
