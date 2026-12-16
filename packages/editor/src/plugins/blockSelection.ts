import type { Node, ResolvedPos } from "prosemirror-model";
import {
  Plugin,
  Selection,
  SelectionRange,
  TextSelection,
} from "prosemirror-state";
import type { Command, EditorState, Transaction } from "prosemirror-state";
import type { Mappable } from "prosemirror-transform";
import { Decoration, DecorationSet } from "prosemirror-view";
import type { EditorView } from "prosemirror-view";

const unitParents = new Set(["doc", "bullet_list", "ordered_list"]);
const longPressMs = 500;
const longPressSlop = 10;

function canHoldBlocks($a: ResolvedPos, $b: ResolvedPos): boolean {
  return (
    $a.pos !== $b.pos &&
    $a.depth === $b.depth &&
    $a.sameParent($b) &&
    !$a.parent.inlineContent &&
    $a.parent.type.spec.tableRole === undefined
  );
}

function positionOf(json: unknown, key: "anchor" | "head"): number {
  if (typeof json !== "object" || json === null || !(key in json)) return 0;
  const value: unknown = Reflect.get(json, key);
  return typeof value === "number" ? value : 0;
}

class BlockBookmark {
  constructor(
    readonly anchor: number,
    readonly head: number,
  ) {}

  map(mapping: Mappable): BlockBookmark {
    return new BlockBookmark(mapping.map(this.anchor), mapping.map(this.head));
  }

  resolve(doc: Node): Selection {
    const $anchor = doc.resolve(this.anchor);
    const $head = doc.resolve(this.head);
    return canHoldBlocks($anchor, $head)
      ? new BlockSelection($anchor, $head)
      : Selection.near($head);
  }
}

export class BlockSelection extends Selection {
  constructor($anchor: ResolvedPos, $head: ResolvedPos) {
    const forward = $anchor.pos <= $head.pos;
    super($anchor, $head, [
      new SelectionRange(forward ? $anchor : $head, forward ? $head : $anchor),
    ]);
  }

  override map(doc: Node, mapping: Mappable): Selection {
    return new BlockBookmark(this.anchor, this.head).map(mapping).resolve(doc);
  }

  override eq(other: Selection): boolean {
    return (
      other instanceof BlockSelection &&
      other.anchor === this.anchor &&
      other.head === this.head
    );
  }

  override toJSON(): { type: string; anchor: number; head: number } {
    return { type: "block", anchor: this.anchor, head: this.head };
  }

  override getBookmark(): BlockBookmark {
    return new BlockBookmark(this.anchor, this.head);
  }

  static override fromJSON(doc: Node, json: unknown): Selection {
    return new BlockBookmark(
      positionOf(json, "anchor"),
      positionOf(json, "head"),
    ).resolve(doc);
  }
}

BlockSelection.prototype.visible = false;
Selection.jsonID("block", BlockSelection);

function selectChildren(
  doc: Node,
  $inside: ResolvedPos,
  depth: number,
  anchorIndex: number,
  headIndex: number,
): BlockSelection {
  const forward = headIndex >= anchorIndex;
  const anchor = $inside.posAtIndex(
    forward ? anchorIndex : anchorIndex + 1,
    depth,
  );
  const head = $inside.posAtIndex(forward ? headIndex + 1 : headIndex, depth);
  return new BlockSelection(doc.resolve(anchor), doc.resolve(head));
}

function chosenIndexes(selection: BlockSelection): {
  anchor: number;
  head: number;
} {
  const forward = selection.anchor < selection.head;
  return {
    anchor: selection.$anchor.index() - (forward ? 0 : 1),
    head: selection.$head.index() - (forward ? 1 : 0),
  };
}

function blockAt($pos: ResolvedPos): BlockSelection | null {
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if (!unitParents.has($pos.node(depth - 1).type.name)) continue;
    const index = $pos.index(depth - 1);
    return selectChildren($pos.doc, $pos, depth - 1, index, index);
  }
  return null;
}

export const selectBlock: Command = (state, dispatch) => {
  if (state.selection instanceof BlockSelection) return false;
  const selection = blockAt(state.selection.$from);
  if (selection === null) return false;
  dispatch?.(state.tr.setSelection(selection));
  return true;
};

export function extendBlocks(by: -1 | 1): Command {
  return (state, dispatch) => {
    const { selection } = state;
    if (!(selection instanceof BlockSelection)) return false;
    const { anchor, head } = chosenIndexes(selection);
    const next = head + by;
    if (next < 0 || next >= selection.$anchor.parent.childCount) return true;
    const depth = selection.$anchor.depth;
    dispatch?.(
      state.tr
        .setSelection(
          selectChildren(state.doc, selection.$anchor, depth, anchor, next),
        )
        .scrollIntoView(),
    );
    return true;
  };
}

export const leaveEditor: Command = (state, dispatch, view) => {
  if (view === undefined) return false;
  if (state.selection instanceof BlockSelection && dispatch !== undefined) {
    dispatch(state.tr.setSelection(Selection.near(state.selection.$from, 1)));
  }
  view.dom.blur();
  return true;
};

function blocksAcross(state: EditorState): BlockSelection | null {
  const { selection } = state;
  if (!(selection instanceof TextSelection) || selection.empty) return null;
  const { $anchor, $head } = selection;
  const depth = $anchor.sharedDepth($head.pos);
  const shared = $anchor.node(depth);
  if (shared.inlineContent || shared.type.spec.tableRole !== undefined) {
    return null;
  }
  return selectChildren(
    state.doc,
    $anchor,
    depth,
    $anchor.index(depth),
    $head.index(depth),
  );
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function touches(element: Element, box: Box): boolean {
  const rect = element.getBoundingClientRect();
  return (
    rect.bottom > box.top &&
    rect.top < box.bottom &&
    rect.right > box.left &&
    rect.left < box.right
  );
}

function touchedChildren(
  view: EditorView,
  parent: Node,
  start: number,
  box: Box,
): number[] {
  const touched: number[] = [];
  parent.forEach((child, offset, index) => {
    const dom = view.nodeDOM(start + offset);
    if (dom instanceof Element && touches(dom, box)) touched.push(index);
  });
  return touched;
}

export function blocksInBox(view: EditorView, box: Box): BlockSelection | null {
  const { doc } = view.state;
  const top = touchedChildren(view, doc, 0, box);
  const first = top[0];
  const last = top.at(-1);
  if (first === undefined || last === undefined) return null;
  const $start = doc.resolve(0);
  if (top.length === 1) {
    const only = doc.child(first);
    const at = $start.posAtIndex(first);
    if (unitParents.has(only.type.name)) {
      const items = touchedChildren(view, only, at + 1, box);
      const from = items[0];
      const to = items.at(-1);
      if (from !== undefined && to !== undefined) {
        return selectChildren(doc, doc.resolve(at + 1), 1, from, to);
      }
    }
  }
  return selectChildren(doc, $start, 0, first, last);
}

function longPress(view: EditorView, event: PointerEvent): () => void {
  const { clientX, clientY } = event;
  const window = view.dom.ownerDocument.defaultView;
  const stop = (): void => {
    if (window !== null) window.clearTimeout(timer);
    view.dom.removeEventListener("pointermove", moved);
    view.dom.removeEventListener("pointerup", stop);
    view.dom.removeEventListener("pointercancel", stop);
  };
  const moved = (next: PointerEvent): void => {
    const distance = Math.hypot(next.clientX - clientX, next.clientY - clientY);
    if (distance > longPressSlop) stop();
  };
  const timer =
    window?.setTimeout(() => {
      stop();
      const found = view.posAtCoords({ left: clientX, top: clientY });
      if (found === null) return;
      const selection = blockAt(view.state.doc.resolve(found.pos));
      if (selection === null) return;
      view.dispatch(view.state.tr.setSelection(selection));
      view.focus();
    }, longPressMs) ?? 0;
  view.dom.addEventListener("pointermove", moved);
  view.dom.addEventListener("pointerup", stop);
  view.dom.addEventListener("pointercancel", stop);
  return stop;
}

export const blockSelectionPlugin = new Plugin({
  appendTransaction(
    transactions: readonly Transaction[],
    _old: EditorState,
    state: EditorState,
  ) {
    if (!transactions.some((tr) => tr.getMeta("pointer") === true)) {
      return null;
    }
    const selection = blocksAcross(state);
    return selection === null ? null : state.tr.setSelection(selection);
  },
  props: {
    decorations(state) {
      const { selection } = state;
      if (!(selection instanceof BlockSelection)) return null;
      const decorations: Decoration[] = [];
      state.doc.nodesBetween(selection.from, selection.to, (node, pos) => {
        if (pos < selection.from || pos + node.nodeSize > selection.to) {
          return true;
        }
        decorations.push(
          Decoration.node(pos, pos + node.nodeSize, {
            class: "block-selected",
          }),
        );
        return false;
      });
      return DecorationSet.create(state.doc, decorations);
    },
    handleDOMEvents: {
      pointerdown(view, event) {
        if (event.pointerType === "touch" && event.isPrimary) {
          longPress(view, event);
        }
        return false;
      },
    },
  },
});
