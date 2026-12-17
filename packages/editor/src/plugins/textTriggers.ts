import { Plugin, PluginKey } from "prosemirror-state";
import type { EditorState, Transaction } from "prosemirror-state";

export interface SlashTrigger {
  from: number;
  to: number;
  query: string;
}

const slashKey = new PluginKey<SlashTrigger | null>("slash");

function opensAt(state: EditorState, from: number): boolean {
  const $from = state.doc.resolve(from);
  if (!$from.parent.isTextblock || $from.parent.type.spec.code === true)
    return false;
  if ($from.parentOffset === 0) return true;
  return /\s/.test(
    $from.parent.textBetween(
      $from.parentOffset - 1,
      $from.parentOffset,
      "\n",
      " ",
    ),
  );
}

function triggerAt(tr: Transaction, from: number): SlashTrigger | null {
  const { selection, doc } = tr;
  if (!selection.empty) return null;
  const head = selection.head;
  const $from = doc.resolve(from);
  if (head <= from || head > $from.end() || from < $from.start()) return null;
  const text = doc.textBetween(from, head, "\n", "\n");
  if (!text.startsWith("/") || text.includes("\n")) return null;
  const query = text.slice(1);
  if (query.startsWith(" ") || query.length > 40) return null;
  return { from, to: head, query };
}

export const slashPlugin = new Plugin<SlashTrigger | null>({
  key: slashKey,
  state: {
    init: () => null,
    apply(tr, previous) {
      const meta: unknown = tr.getMeta(slashKey);
      if (meta === "close") return null;
      if (typeof meta === "number") return triggerAt(tr, meta);
      if (previous === null) return null;
      if (!tr.docChanged && !tr.selectionSet) return previous;
      return triggerAt(tr, tr.mapping.map(previous.from));
    },
  },
  props: {
    handleTextInput(view, from, to, text) {
      if (text !== "/" || !opensAt(view.state, from)) return false;
      view.dispatch(
        view.state.tr.insertText(text, from, to).setMeta(slashKey, from),
      );
      return true;
    },
    handleKeyDown(view, event) {
      if (event.key !== "Escape" || slashKey.getState(view.state) == null)
        return false;
      view.dispatch(view.state.tr.setMeta(slashKey, "close"));
      return true;
    },
  },
});

export function slashTrigger(state: EditorState): SlashTrigger | null {
  return slashKey.getState(state) ?? null;
}

export function closeSlash(tr: Transaction): Transaction {
  return tr.setMeta(slashKey, "close");
}
