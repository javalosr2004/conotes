import { Plugin, PluginKey } from "prosemirror-state";
import type { EditorState, Transaction } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { highlightedRange } from "./commentHighlights";

export interface CardSlot {
  threadId: string;
  element: HTMLElement;
}

interface SlotState {
  slot: CardSlot | null;
  at: number | null;
}

const slotKey = new PluginKey<SlotState>("cardSlot");

function afterTopBlock(state: EditorState, at: number): number {
  const resolved = state.doc.resolve(Math.min(at, state.doc.content.size));
  return resolved.depth === 0 ? resolved.pos : resolved.after(1);
}

function isSlot(value: unknown): value is CardSlot | null {
  return value === null || (typeof value === "object" && "element" in value);
}

export const cardSlotPlugin = new Plugin<SlotState>({
  key: slotKey,
  state: {
    init: () => ({ slot: null, at: null }),
    apply(tr, previous, _old, state) {
      const meta: unknown = tr.getMeta(slotKey);
      const slot = isSlot(meta) ? meta : previous.slot;
      if (slot === null) return { slot, at: null };
      const range = highlightedRange(state, slot.threadId);
      if (range !== null) return { slot, at: afterTopBlock(state, range.to) };
      const at = previous.at === null ? null : tr.mapping.map(previous.at);
      return { slot, at };
    },
  },
  props: {
    decorations(state) {
      const { slot, at } = slotKey.getState(state) ?? { slot: null, at: null };
      if (slot === null || at === null) return null;
      const widget = Decoration.widget(at, slot.element, {
        side: 1,
        key: "comment-card",
        stopEvent: () => true,
        ignoreSelection: true,
      });
      return DecorationSet.create(state.doc, [widget]);
    },
  },
});

export function setCardSlot(
  state: EditorState,
  slot: CardSlot | null,
): Transaction {
  if (slot !== null) slot.element.contentEditable = "false";
  return state.tr.setMeta(slotKey, slot).setMeta("addToHistory", false);
}
