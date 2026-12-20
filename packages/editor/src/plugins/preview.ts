import type { Node } from "prosemirror-model";
import { Plugin, PluginKey } from "prosemirror-state";
import type { EditorState, Transaction } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";

export interface PreviewPlace {
  editId: string;
  from: number;
  to: number;
  element: HTMLElement;
}

type PreviewChange =
  { kind: "add"; preview: PreviewPlace } | { kind: "remove"; editId: string };

interface PreviewState {
  previews: readonly PreviewPlace[];
  decorations: DecorationSet;
}

const previewKey = new PluginKey<PreviewState>("preview");

function isChange(value: unknown): value is PreviewChange {
  return (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    (value.kind === "add" || value.kind === "remove")
  );
}

function blockEnd(doc: Node, pos: number): number {
  const resolved = doc.resolve(pos);
  return resolved.depth >= 1 ? resolved.after(1) : pos;
}

function replaced(doc: Node, from: number, to: number): Decoration[] {
  const hidden: Decoration[] = [];
  const attrs = { class: "preview-replaced" };
  doc.nodesBetween(from, to, (node, pos) => {
    const end = pos + node.nodeSize;
    const inner = node.isTextblock ? 1 : 0;
    if (pos + inner >= from && end - inner <= to) {
      hidden.push(Decoration.node(pos, end, attrs));
      return false;
    }
    if (!node.isTextblock) return true;
    const start = Math.max(from, pos + 1);
    const stop = Math.min(to, end - 1);
    if (start < stop) hidden.push(Decoration.inline(start, stop, attrs));
    return false;
  });
  return hidden;
}

function decorate(doc: Node, previews: readonly PreviewPlace[]): DecorationSet {
  const decorations = previews.flatMap((preview) => [
    ...(preview.from < preview.to
      ? replaced(doc, preview.from, preview.to)
      : []),
    Decoration.widget(blockEnd(doc, preview.to), preview.element, {
      key: preview.editId,
      side: 1,
      ignoreSelection: true,
      stopEvent: () => true,
    }),
  ]);
  return DecorationSet.create(doc, decorations);
}

function changed(
  previews: readonly PreviewPlace[],
  change: PreviewChange,
): readonly PreviewPlace[] {
  switch (change.kind) {
    case "add":
      return [
        ...previews.filter((item) => item.editId !== change.preview.editId),
        change.preview,
      ];
    case "remove":
      return previews.filter((item) => item.editId !== change.editId);
  }
}

export const previewPlugin = new Plugin<PreviewState>({
  key: previewKey,
  state: {
    init: () => ({ previews: [], decorations: DecorationSet.empty }),
    apply(tr, previous) {
      const meta: unknown = tr.getMeta(previewKey);
      const change = isChange(meta) ? meta : null;
      if (change === null && !tr.docChanged) return previous;
      const mapped = tr.docChanged
        ? previous.previews.map((preview) => ({
            ...preview,
            from: tr.mapping.map(preview.from, 1),
            to: Math.max(
              tr.mapping.map(preview.from, 1),
              tr.mapping.map(preview.to, -1),
            ),
          }))
        : previous.previews;
      const previews = change === null ? mapped : changed(mapped, change);
      if (previews.length === 0 && previous.previews.length === 0) {
        return previous;
      }
      return { previews, decorations: decorate(tr.doc, previews) };
    },
  },
  props: {
    decorations: (state) => previewKey.getState(state)?.decorations,
  },
});

export function addPreview(
  state: EditorState,
  preview: PreviewPlace,
): Transaction {
  const change: PreviewChange = { kind: "add", preview };
  return state.tr.setMeta(previewKey, change);
}

export function removePreview(tr: Transaction, editId: string): Transaction {
  const change: PreviewChange = { kind: "remove", editId };
  return tr.setMeta(previewKey, change);
}

export function previewOver(
  state: EditorState,
  from: number,
  to: number,
): string | null {
  const over = previewKey
    .getState(state)
    ?.previews.find((preview) => preview.from === from && preview.to === to);
  return over?.editId ?? null;
}

export function hasPreview(state: EditorState, editId: string): boolean {
  return (
    previewKey
      .getState(state)
      ?.previews.some((preview) => preview.editId === editId) ?? false
  );
}
