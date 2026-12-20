import { parseMarkdown } from "@conotes/core";
import { closeHistory } from "prosemirror-history";
import { Slice } from "prosemirror-model";
import { Plugin, PluginKey } from "prosemirror-state";
import type { EditorState, Transaction } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import type { EditorView } from "prosemirror-view";

export interface HeldPlace {
  insert(markdown: string): boolean;
  release(): void;
}

interface Held {
  id: string;
  label: string;
  at: number;
}

const key = new PluginKey<readonly Held[]>("heldPlaces");

function isHeldList(value: unknown): value is readonly Held[] {
  return Array.isArray(value);
}

function heldIn(state: EditorState): readonly Held[] {
  return key.getState(state) ?? [];
}

function setHeld(tr: Transaction, held: readonly Held[]): Transaction {
  return tr.setMeta(key, held).setMeta("addToHistory", false);
}

export const heldPlacesPlugin = new Plugin<readonly Held[]>({
  key,
  state: {
    init: () => [],
    apply(tr, held) {
      const next: unknown = tr.getMeta(key);
      if (isHeldList(next)) return next;
      if (!tr.docChanged || held.length === 0) return held;
      return held.flatMap((place) => {
        const { pos, deletedAcross } = tr.mapping.mapResult(place.at);
        return deletedAcross ? [] : [{ ...place, at: pos }];
      });
    },
  },
  props: {
    decorations: (state) =>
      DecorationSet.create(
        state.doc,
        heldIn(state).map(({ id, label, at }) =>
          Decoration.widget(
            at,
            (view) => {
              const mark = view.dom.ownerDocument.createElement("span");
              mark.className = "held-place";
              mark.contentEditable = "false";
              mark.setAttribute("role", "status");
              mark.textContent = label;
              return mark;
            },
            { key: id, side: 1 },
          ),
        ),
      ),
  },
});

export function keepPlaces(from: EditorState, tr: Transaction): Transaction {
  const held = heldIn(from);
  if (held.length === 0) return tr;
  const before = from.doc.content;
  const after = tr.doc.content;
  const start = before.findDiffStart(after);
  const end = before.findDiffEnd(after);
  if (start === null || end === null) return setHeld(tr, held);
  const moved = (at: number): number => {
    if (at <= start && at < end.a) return at;
    return at >= end.a ? at + end.b - end.a : Math.max(start, end.b);
  };
  return setHeld(
    tr,
    held.map((place) => ({
      ...place,
      at: Math.min(moved(place.at), after.size),
    })),
  );
}

export function insertedSlice(markdown: string): Slice {
  const { content, childCount, firstChild } = parseMarkdown(markdown).doc;
  return childCount === 1 && firstChild?.type.name === "paragraph"
    ? Slice.maxOpen(content)
    : new Slice(content, 0, 0);
}

export function holdPlace(view: EditorView, label: string): HeldPlace {
  const id = crypto.randomUUID();
  const { tr, selection } = view.state;
  view.dispatch(
    setHeld(tr, [...heldIn(view.state), { id, label, at: selection.to }]),
  );
  const release = (): number | null => {
    if (view.isDestroyed) return null;
    const held = heldIn(view.state);
    const place = held.find((other) => other.id === id);
    if (place === undefined) return null;
    view.dispatch(
      setHeld(
        view.state.tr,
        held.filter((other) => other !== place),
      ),
    );
    return place.at;
  };
  return {
    release() {
      release();
    },
    insert(markdown) {
      const at = release();
      if (at === null) return false;
      const { tr, doc } = view.state;
      if (doc.resolve(at).parent.type.spec.code) tr.insertText(markdown, at);
      else tr.replaceRange(at, at, insertedSlice(markdown));
      view.dispatch(closeHistory(tr.scrollIntoView()));
      view.dispatch(closeHistory(view.state.tr));
      return true;
    },
  };
}
