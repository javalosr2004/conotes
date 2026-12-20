import { parseMarkdown, schema, wikiTarget } from "@conotes/core";
import { InputRule } from "prosemirror-inputrules";
import type { EditorState, Transaction } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { closeWiki, wikiTrigger } from "../plugins/textTriggers";

function replaceWiki(
  state: EditorState,
  from: number,
  to: number,
  source: string,
): Transaction | null {
  const paragraph = parseMarkdown(source).doc.firstChild;
  const node = paragraph?.firstChild;
  if (paragraph?.childCount !== 1 || !node) return null;
  const href: unknown =
    node.type === schema.nodes.image
      ? node.attrs.src
      : schema.marks.link.isInSet(node.marks)?.attrs.href;
  if (typeof href !== "string" || wikiTarget(href) === null) return null;
  const link = schema.marks.link.isInSet(node.marks);
  let replacement = node;
  if (link) {
    const neighbor = (
      pos: number,
      side: "nodeBefore" | "nodeAfter",
    ): number => {
      const mark = schema.marks.link.isInSet(
        state.doc.resolve(pos)[side]?.marks ?? [],
      );
      return mark && wikiTarget(String(mark.attrs.href)) !== null
        ? Number(mark.attrs.wikiIndex)
        : -1;
    };
    const index = neighbor(from, "nodeBefore") + 1;
    const wikiIndex = index === neighbor(to, "nodeAfter") ? index + 1 : index;
    const mark = link.type.create({ ...link.attrs, wikiIndex });
    replacement = node.mark(mark.addToSet(node.marks));
  }
  const tr = state.tr
    .replaceWith(from, to, replacement)
    .removeStoredMark(schema.marks.link);
  return closeWiki(tr);
}

export const wikiRule = new InputRule(
  /!?\[\[[^[\]\n]+\]\]$/,
  (state, match, from, to) => {
    const at = state.doc.resolve(from);
    if (
      at.nodeBefore?.text?.endsWith("\\") === true ||
      state.doc.rangeHasMark(from, to, schema.marks.code)
    )
      return null;
    return replaceWiki(state, from, to, match[0]);
  },
);

export function chooseWiki(view: EditorView, target: string): boolean {
  const trigger = wikiTrigger(view.state);
  if (!trigger) return false;
  const source = view.state.doc.textBetween(trigger.from, trigger.to);
  const tr = replaceWiki(
    view.state,
    trigger.from,
    trigger.to,
    source.slice(0, source.length - trigger.query.length) + target + "]]",
  );
  if (!tr) return false;
  view.dispatch(tr.scrollIntoView());
  view.focus();
  return true;
}
