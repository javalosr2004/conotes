import { Fragment } from "prosemirror-model";
import type { Node } from "prosemirror-model";
import { readPage, writePage } from "./pageFile";

function withArtifactsInline(node: Node): Node {
  if (node.type.name === "artifact") {
    return node.attrs.inline === true
      ? node
      : node.type.create({ ...node.attrs, inline: true });
  }
  if (node.isLeaf || node.isTextblock) return node;
  const children: Node[] = [];
  node.forEach((child) => {
    children.push(withArtifactsInline(child));
  });
  return children.some((child, index) => child !== node.child(index))
    ? node.copy(Fragment.from(children))
    : node;
}

export function showArtifactsInline(file: string): string | null {
  const source = readPage(file);
  const doc = withArtifactsInline(source.markdown.doc);
  return doc === source.markdown.doc ? null : writePage(source, doc);
}
