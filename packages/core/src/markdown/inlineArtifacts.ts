import { Fragment } from "prosemirror-model";
import type { Node } from "prosemirror-model";
import { schema } from "../schema/schema";
import { framesInline } from "./blockTokens";

export function shownInline(artifact: Node): Node {
  const href = String(artifact.attrs.href);
  if (framesInline(href)) {
    return artifact.type.create({ ...artifact.attrs, inline: true });
  }
  const image = schema.nodes.image.create({
    src: href,
    alt: String(artifact.attrs.title),
  });
  return schema.nodes.paragraph.create(null, image);
}

function withArtifactsInline(node: Node): Node {
  if (node.type.name === "artifact") {
    return node.attrs.inline === true ? node : shownInline(node);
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

export function artifactsShownInline(doc: Node): Node | null {
  const shown = withArtifactsInline(doc);
  return shown === doc ? null : shown;
}
