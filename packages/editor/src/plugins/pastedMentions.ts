import { Fragment, Slice } from "prosemirror-model";
import type { Mark, Node } from "prosemirror-model";
import { Plugin } from "prosemirror-state";

function isMention(mark: Mark): boolean {
  const href: unknown = mark.attrs.href;
  return (
    mark.type.name === "link" &&
    typeof href === "string" &&
    href.startsWith("mention:")
  );
}

function unlinked(fragment: Fragment): Fragment {
  const nodes: Node[] = [];
  fragment.forEach((node) => {
    nodes.push(
      node.isText
        ? node.mark(node.marks.filter((mark) => !isMention(mark)))
        : node.copy(unlinked(node.content)),
    );
  });
  return Fragment.from(nodes);
}

export const pastedMentionsPlugin = new Plugin({
  props: {
    transformPasted: (slice) =>
      new Slice(unlinked(slice.content), slice.openStart, slice.openEnd),
  },
});
