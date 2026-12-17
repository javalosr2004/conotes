import { Plugin, PluginKey } from "prosemirror-state";
import type { EditorState, Transaction } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { fromConfirmed } from "./confirmedPositions";

export interface HighlightRange {
  id: string;
  from: number;
  to: number;
}

interface HighlightState {
  ranges: readonly HighlightRange[];
  active: string | null;
  draft: HighlightRange | null;
  decorations: DecorationSet;
}

type HighlightChange =
  | { kind: "ranges"; ranges: readonly HighlightRange[] }
  | { kind: "one"; id: string; range: HighlightRange | null }
  | { kind: "active"; id: string | null }
  | { kind: "draft"; range: HighlightRange | null };

const draftId = "draft";

const highlightKey = new PluginKey<HighlightState>("commentHighlights");

function isChange(value: unknown): value is HighlightChange {
  return (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    (value.kind === "ranges" ||
      value.kind === "one" ||
      value.kind === "active" ||
      value.kind === "draft")
  );
}

function highlightClass(range: HighlightRange, active: string | null): string {
  if (range.id === draftId) return "comment-highlight is-draft";
  return range.id === active
    ? "comment-highlight is-active"
    : "comment-highlight";
}

function decorationsOf(
  tr: Transaction,
  range: HighlightRange,
  active: string | null,
): Decoration[] {
  const attrs = {
    class: highlightClass(range, active),
    "data-thread-id": range.id,
  };
  const found = [
    Decoration.inline(range.from, range.to, attrs, {
      inclusiveStart: false,
      inclusiveEnd: false,
    }),
  ];
  tr.doc.nodesBetween(range.from, range.to, (node, pos) => {
    if (!node.isBlock || !node.isLeaf) return true;
    if (pos >= range.from && pos + node.nodeSize <= range.to) {
      found.push(Decoration.node(pos, pos + node.nodeSize, attrs));
    }
    return false;
  });
  return found;
}

function decorate(
  tr: Transaction,
  ranges: readonly HighlightRange[],
  active: string | null,
  draft: HighlightRange | null,
): DecorationSet {
  const shown = draft === null ? ranges : [...ranges, draft];
  const decorations = shown
    .filter((range) => range.from < range.to)
    .flatMap((range) => decorationsOf(tr, range, active));
  return DecorationSet.create(tr.doc, decorations);
}

function mapRanges(
  tr: Transaction,
  ranges: readonly HighlightRange[],
): HighlightRange[] {
  return ranges.map((range) => ({
    ...range,
    from: tr.mapping.map(range.from, 1),
    to: tr.mapping.map(range.to, -1),
  }));
}

function changedRanges(
  ranges: readonly HighlightRange[],
  change: HighlightChange | undefined,
): readonly HighlightRange[] {
  if (change?.kind === "ranges") return change.ranges;
  if (change?.kind !== "one") return ranges;
  const others = ranges.filter((range) => range.id !== change.id);
  return change.range === null ? others : [...others, change.range];
}

export function commentHighlightsPlugin(
  onClick: (id: string) => void,
): Plugin<HighlightState> {
  return new Plugin<HighlightState>({
    key: highlightKey,
    state: {
      init: () => ({
        ranges: [],
        active: null,
        draft: null,
        decorations: DecorationSet.empty,
      }),
      apply(tr, previous) {
        const meta: unknown = tr.getMeta(highlightKey);
        const change = isChange(meta) ? meta : undefined;
        if (change === undefined && !tr.docChanged) return previous;
        const mapped = tr.docChanged
          ? mapRanges(tr, previous.ranges)
          : previous.ranges;
        const ranges = changedRanges(mapped, change);
        const active = change?.kind === "active" ? change.id : previous.active;
        const kept =
          previous.draft !== null && tr.docChanged
            ? (mapRanges(tr, [previous.draft])[0] ?? null)
            : previous.draft;
        const draft = change?.kind === "draft" ? change.range : kept;
        return {
          ranges,
          active,
          draft,
          decorations: decorate(tr, ranges, active, draft),
        };
      },
    },
    props: {
      decorations: (state) => highlightKey.getState(state)?.decorations,
      handleDOMEvents: {
        click(_view, event) {
          const target = event.target;
          if (!(target instanceof Element)) return false;
          const id = target
            .closest("[data-thread-id]")
            ?.getAttribute("data-thread-id");
          if (id != null && id !== draftId) onClick(id);
          return false;
        },
      },
    },
  });
}

function current(state: EditorState, range: HighlightRange): HighlightRange {
  return {
    id: range.id,
    from: fromConfirmed(state, range.from, 1),
    to: fromConfirmed(state, range.to, -1),
  };
}

export function setHighlights(
  state: EditorState,
  ranges: readonly HighlightRange[],
): Transaction {
  const change: HighlightChange = {
    kind: "ranges",
    ranges: ranges.map((range) => current(state, range)),
  };
  return state.tr.setMeta(highlightKey, change);
}

export function setHighlight(
  state: EditorState,
  id: string,
  range: HighlightRange | null,
): Transaction {
  const change: HighlightChange = {
    kind: "one",
    id,
    range: range === null ? null : current(state, range),
  };
  return state.tr.setMeta(highlightKey, change);
}

export function setActiveHighlight(
  state: EditorState,
  id: string | null,
): Transaction {
  const change: HighlightChange = { kind: "active", id };
  return state.tr.setMeta(highlightKey, change);
}

export function setDraftHighlight(
  state: EditorState,
  range: { from: number; to: number } | null,
): Transaction {
  const change: HighlightChange = {
    kind: "draft",
    range: range === null ? null : { id: draftId, ...range },
  };
  return state.tr.setMeta(highlightKey, change);
}

export function highlightedRange(
  state: EditorState,
  id: string,
): HighlightRange | null {
  const highlights = highlightKey.getState(state);
  if (highlights === undefined) return null;
  if (id === draftId) return highlights.draft;
  return highlights.ranges.find((range) => range.id === id) ?? null;
}
