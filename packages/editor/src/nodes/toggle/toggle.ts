import { schema } from "@conotes/core";
import { Fragment } from "prosemirror-model";
import type { Node } from "prosemirror-model";
import { Plugin, PluginKey, TextSelection } from "prosemirror-state";
import type { Command, EditorState, Transaction } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";

const toggleKey = new PluginKey<DecorationSet>("toggle");

function openDecoration(pos: number, node: Node): Decoration {
  return Decoration.node(
    pos,
    pos + node.nodeSize,
    { "data-open": "true" },
    { open: true },
  );
}

export function isOpenDecoration(decoration: Decoration): boolean {
  const spec: unknown = decoration.spec;
  return typeof spec === "object" && spec !== null && "open" in spec;
}

function openAt(set: DecorationSet, pos: number): Decoration | undefined {
  return set
    .find(pos, pos + 1, (spec) => spec !== null)
    .find(
      (decoration) => decoration.from === pos && isOpenDecoration(decoration),
    );
}

function withSelectionShown(
  set: DecorationSet,
  state: EditorState,
): DecorationSet {
  const { $from } = state.selection;
  let next = set;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type !== schema.nodes.toggle || $from.index(depth) === 0) continue;
    const pos = $from.before(depth);
    if (openAt(next, pos) === undefined) {
      next = next.add(state.doc, [openDecoration(pos, node)]);
    }
  }
  return next;
}

export const togglePlugin = new Plugin<DecorationSet>({
  key: toggleKey,
  state: {
    init: () => DecorationSet.empty,
    apply(tr, set, _old, state) {
      let next = set.map(tr.mapping, tr.doc);
      const flip: unknown = tr.getMeta(toggleKey);
      if (typeof flip === "number") {
        const open = openAt(next, flip);
        const node = tr.doc.nodeAt(flip);
        if (open !== undefined) next = next.remove([open]);
        else if (node?.type === schema.nodes.toggle) {
          next = next.add(tr.doc, [openDecoration(flip, node)]);
        }
      }
      return tr.selectionSet || tr.docChanged
        ? withSelectionShown(next, state)
        : next;
    },
  },
  props: {
    decorations: (state) => toggleKey.getState(state),
  },
});

export function flipToggle(tr: Transaction, pos: number): Transaction {
  return tr.setMeta(toggleKey, pos);
}

export function isToggleOpen(state: EditorState, pos: number): boolean {
  const set = toggleKey.getState(state);
  return set !== undefined && openAt(set, pos) !== undefined;
}

export const insertToggle: Command = (state, dispatch) => {
  const { $from } = state.selection;
  const block = $from.parent;
  if (!block.isTextblock || block.type.spec.code === true) return false;
  const depth = $from.depth;
  const pos = $from.before(depth);
  const summary = schema.nodes.toggle_summary.create(
    null,
    block.textContent === "" ? null : schema.text(block.textContent),
  );
  const toggle = schema.nodes.toggle.create(null, [
    summary,
    schema.nodes.paragraph.create(),
  ]);
  if (
    !$from
      .node(depth - 1)
      .canReplace(
        $from.index(depth - 1),
        $from.index(depth - 1) + 1,
        Fragment.from(toggle),
      )
  ) {
    return false;
  }
  if (dispatch === undefined) return true;
  const tr = state.tr.replaceWith(pos, pos + block.nodeSize, toggle);
  tr.setSelection(TextSelection.create(tr.doc, pos + 2 + summary.content.size));
  dispatch(flipToggle(tr, pos).scrollIntoView());
  return true;
};

export const enterInSummary: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parent.type !== schema.nodes.toggle_summary) return false;
  if (dispatch === undefined) return true;
  const togglePos = $from.before($from.depth - 1);
  const bodyStart = $from.after();
  const tr = state.tr.insert(bodyStart, schema.nodes.paragraph.create());
  tr.setSelection(TextSelection.create(tr.doc, bodyStart + 1));
  dispatch(
    (isToggleOpen(state, togglePos)
      ? tr
      : flipToggle(tr, togglePos)
    ).scrollIntoView(),
  );
  return true;
};

export const backspaceInSummary: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parent.type !== schema.nodes.toggle_summary) return false;
  if ($from.parentOffset > 0) return false;
  const toggle = $from.node($from.depth - 1);
  const pos = $from.before($from.depth - 1);
  if (dispatch === undefined) return true;
  const blocks: Node[] = [
    schema.nodes.paragraph.create(null, $from.parent.content),
  ];
  toggle.forEach((child, _offset, index) => {
    if (index > 0) blocks.push(child);
  });
  const tr = state.tr.replaceWith(pos, pos + toggle.nodeSize, blocks);
  tr.setSelection(TextSelection.create(tr.doc, pos + 1));
  dispatch(tr.scrollIntoView());
  return true;
};
