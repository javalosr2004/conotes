import {
  mentionIdOf,
  mentionRange,
  mentionsInDoc,
  mentionTarget,
} from "@conotes/core";
import { Plugin, PluginKey } from "prosemirror-state";
import type { EditorState, Transaction } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import type { EditorView } from "prosemirror-view";

interface PendingState {
  waiting: readonly string[];
  sent: readonly string[];
}

type Action = "send" | "cancel";

const key = new PluginKey<PendingState>("pendingMentions");
const addKey = "pendingMentionAdded";
const empty: PendingState = { waiting: [], sent: [] };

export function pendingMentions(state: EditorState): readonly string[] {
  return key.getState(state)?.waiting ?? [];
}

export function waitToSend(tr: Transaction, href: string): Transaction {
  const id = mentionIdOf(href);
  if (mentionTarget(href)?.kind !== "agent" || id === null) return tr;
  return tr.setMeta(addKey, id);
}

function settle(
  tr: Transaction,
  previous: PendingState,
  state: EditorState,
): PendingState {
  const action: unknown = tr.getMeta(key);
  const added: unknown = tr.getMeta(addKey);
  const fresh = typeof added === "string" ? [added] : [];
  if (previous.waiting.length === 0 && fresh.length === 0) {
    return previous.sent.length === 0 ? previous : empty;
  }
  const sent: string[] = [];
  const { $head } = state.selection;
  const waiting = [...previous.waiting, ...fresh].filter((id) => {
    const range = mentionRange(state.doc, id);
    if (range === null) return false;
    const here = state.doc.resolve(range.from).sameParent($head);
    if (here && action === "cancel") return false;
    if (here && action !== "send") return true;
    sent.push(id);
    return false;
  });
  return { waiting, sent };
}

function hints(state: EditorState): DecorationSet {
  const waiting = pendingMentions(state);
  if (waiting.length === 0) return DecorationSet.empty;
  const decorations: Decoration[] = [];
  const names: string[] = [];
  let end = 0;
  for (const id of waiting) {
    const range = mentionRange(state.doc, id);
    if (range === null) continue;
    const name = state.doc.textBetween(range.from, range.to).replace(/^@/, "");
    decorations.push(
      Decoration.inline(range.from, range.to, {
        class: "mention-pending",
        title: `Not sent yet. Press Enter to send it to ${name}`,
      }),
    );
    names.push(name);
    end = state.doc.resolve(range.from).end();
  }
  const text = `↵ to send to ${names.join(" and ")}`;
  decorations.push(
    Decoration.widget(
      end,
      (view) => {
        const hint = view.dom.ownerDocument.createElement("span");
        hint.className = "mention-hint";
        hint.contentEditable = "false";
        hint.textContent = text;
        return hint;
      },
      { side: 1, key: text, ignoreSelection: true },
    ),
  );
  return DecorationSet.create(state.doc, decorations);
}

function dispatch(view: EditorView, action: Action): boolean {
  if (pendingMentions(view.state).length === 0) return false;
  view.dispatch(view.state.tr.setMeta(key, action));
  return true;
}

export function pendingMentionsPlugin(
  onSend: (mentionId: string, text: string) => void,
): Plugin<PendingState> {
  return new Plugin<PendingState>({
    key,
    state: {
      init: () => empty,
      apply: (tr, previous, _old, state) => settle(tr, previous, state),
    },
    view: () => ({
      update(view, before) {
        const now = key.getState(view.state);
        if (now === undefined || now === key.getState(before)) return;
        for (const { id, context } of mentionsInDoc(view.state.doc))
          if (id !== null && now.sent.includes(id)) onSend(id, context);
      },
    }),
    props: {
      decorations: hints,
      handleKeyDown(view, event) {
        if (event.key === "Escape") return dispatch(view, "cancel");
        if (event.key !== "Enter" || event.shiftKey || event.isComposing)
          return false;
        if (event.metaKey || event.ctrlKey || event.altKey) return false;
        const { empty: caret, $head } = view.state.selection;
        if (!caret || $head.parentOffset !== $head.parent.content.size)
          return false;
        return dispatch(view, "send");
      },
      handleDOMEvents: {
        blur(view) {
          if (view.dom.ownerDocument.hasFocus()) dispatch(view, "send");
          return false;
        },
      },
    },
  });
}
