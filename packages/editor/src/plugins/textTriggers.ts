import { Plugin, PluginKey } from "prosemirror-state";
import type { EditorState, Transaction } from "prosemirror-state";

export interface TextTrigger {
  from: number;
  to: number;
  query: string;
}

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

function triggerAt(
  char: string,
  tr: Transaction,
  from: number,
): TextTrigger | null {
  const { selection, doc } = tr;
  if (!selection.empty) return null;
  const head = selection.head;
  const $from = doc.resolve(from);
  if (head <= from || head > $from.end() || from < $from.start()) return null;
  const text = doc.textBetween(from, head, "\n", "\n");
  if (!text.startsWith(char) || text.includes("\n")) return null;
  const query = text.slice(1);
  if (query.startsWith(" ") || query.length > 40) return null;
  return { from, to: head, query };
}

function textTrigger(char: string, name: string) {
  const key = new PluginKey<TextTrigger | null>(name);
  const plugin = new Plugin<TextTrigger | null>({
    key,
    state: {
      init: () => null,
      apply(tr, previous) {
        const meta: unknown = tr.getMeta(key);
        if (meta === "close") return null;
        if (typeof meta === "number") return triggerAt(char, tr, meta);
        if (previous === null) return null;
        if (!tr.docChanged && !tr.selectionSet) return previous;
        return triggerAt(char, tr, tr.mapping.map(previous.from));
      },
    },
    props: {
      handleTextInput(view, from, to, text) {
        if (text !== char || !opensAt(view.state, from)) return false;
        view.dispatch(
          view.state.tr.insertText(text, from, to).setMeta(key, from),
        );
        return true;
      },
      handleKeyDown(view, event) {
        if (event.key !== "Escape" || key.getState(view.state) == null)
          return false;
        view.dispatch(view.state.tr.setMeta(key, "close"));
        return true;
      },
    },
  });
  return {
    plugin,
    trigger: (state: EditorState): TextTrigger | null =>
      key.getState(state) ?? null,
    close: (tr: Transaction): Transaction => tr.setMeta(key, "close"),
  };
}

const slash = textTrigger("/", "slash");
const mention = textTrigger("@", "mention");

export const slashPlugin = slash.plugin;
export const slashTrigger = slash.trigger;
export const closeSlash = slash.close;
export const mentionPlugin = mention.plugin;
export const mentionTrigger = mention.trigger;
export const closeMention = mention.close;
