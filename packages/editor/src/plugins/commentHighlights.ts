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
  decorations: DecorationSet;
}

type HighlightChange =
  | { kind: "ranges"; ranges: readonly HighlightRange[] }
  | { kind: "active"; id: string | null };

const highlightKey = new PluginKey<HighlightState>("commentHighlights");

function isChange(value: unknown): value is HighlightChange {
  return (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    (value.kind === "ranges" || value.kind === "active")
  );
}

function decorate(
  tr: Transaction,
  ranges: readonly HighlightRange[],
  active: string | null,
): DecorationSet {
  const decorations = ranges
    .filter((range) => range.from < range.to)
    .map((range) =>
      Decoration.inline(
        range.from,
        range.to,
        {
          class:
            range.id === active
              ? "comment-highlight is-active"
              : "comment-highlight",
          "data-thread-id": range.id,
        },
        { inclusiveStart: false, inclusiveEnd: false },
      ),
    );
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

export function commentHighlightsPlugin(
  onClick: (id: string) => void,
): Plugin<HighlightState> {
  return new Plugin<HighlightState>({
    key: highlightKey,
    state: {
      init: () => ({
        ranges: [],
        active: null,
        decorations: DecorationSet.empty,
      }),
      apply(tr, previous) {
        const meta: unknown = tr.getMeta(highlightKey);
        const change = isChange(meta) ? meta : undefined;
        if (change === undefined && !tr.docChanged) return previous;
        const mapped = tr.docChanged
          ? mapRanges(tr, previous.ranges)
          : previous.ranges;
        const ranges = change?.kind === "ranges" ? change.ranges : mapped;
        const active = change?.kind === "active" ? change.id : previous.active;
        return { ranges, active, decorations: decorate(tr, ranges, active) };
      },
    },
    props: {
      decorations: (state) => highlightKey.getState(state)?.decorations,
      handleClick(view, pos) {
        const ranges = highlightKey.getState(view.state)?.ranges ?? [];
        const hit = ranges.find((range) => range.from <= pos && pos < range.to);
        if (hit !== undefined) onClick(hit.id);
        return false;
      },
    },
  });
}

export function setHighlights(
  state: EditorState,
  ranges: readonly HighlightRange[],
): Transaction {
  const current = ranges.map((range) => ({
    id: range.id,
    from: fromConfirmed(state, range.from, 1),
    to: fromConfirmed(state, range.to, -1),
  }));
  const change: HighlightChange = { kind: "ranges", ranges: current };
  return state.tr.setMeta(highlightKey, change);
}

export function setActiveHighlight(
  state: EditorState,
  id: string | null,
): Transaction {
  const change: HighlightChange = { kind: "active", id };
  return state.tr.setMeta(highlightKey, change);
}

export function highlightOrder(state: EditorState): string[] {
  return (highlightKey.getState(state)?.ranges ?? [])
    .toSorted((a, b) => a.from - b.from)
    .map((range) => range.id);
}
