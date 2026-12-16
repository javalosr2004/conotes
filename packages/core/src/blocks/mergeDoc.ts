import type { Node } from "prosemirror-model";
import { mergeBlocks } from "./merge.hot";

export interface BlockConflict {
  from: number;
  ours: number;
  theirs: number;
}

export interface DocMerge {
  doc: Node;
  conflicts: BlockConflict[];
}

function childrenOf(doc: Node): Node[] {
  const children: Node[] = [];
  doc.forEach((child) => children.push(child));
  return children;
}

export function mergeDoc(base: Node, ours: Node, theirs: Node): DocMerge {
  const blocks: Node[] = [];
  const conflicts: BlockConflict[] = [];
  const chunks = mergeBlocks(
    childrenOf(base),
    childrenOf(ours),
    childrenOf(theirs),
    (a, b) => a.eq(b),
  );
  for (const chunk of chunks) {
    if (chunk.kind === "clean") {
      blocks.push(...chunk.blocks);
      continue;
    }
    conflicts.push({
      from: blocks.length,
      ours: chunk.ours.length,
      theirs: chunk.theirs.length,
    });
    blocks.push(...chunk.ours, ...chunk.theirs);
  }
  const doc = ours.type.createAndFill(null, blocks);
  if (doc === null) throw new Error("Merged blocks do not form a document");
  return { doc, conflicts };
}
