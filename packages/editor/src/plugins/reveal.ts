import type { Node } from "prosemirror-model";
import { Plugin, PluginKey } from "prosemirror-state";
import type { Transaction } from "prosemirror-state";
import type { Mapping } from "prosemirror-transform";
import { Decoration, DecorationSet } from "prosemirror-view";

export const revealTickMs = 33;
const revealTicks = 30;
const slowestWordsPerTick = 1 / 3;

export interface RevealRange {
  from: number;
  to: number;
}

interface Reveal extends RevealRange {
  shown: number;
  wordsPerTick: number;
  owed: number;
  color: string;
}

type RevealChange =
  | { kind: "add"; ranges: readonly RevealRange[]; color: string }
  | { kind: "tick" };

interface RevealState {
  reveals: readonly Reveal[];
  decorations: DecorationSet;
}

const revealKey = new PluginKey<RevealState>("reveal");
const empty: RevealState = { reveals: [], decorations: DecorationSet.empty };

function isChange(value: unknown): value is RevealChange {
  return (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    (value.kind === "add" || value.kind === "tick")
  );
}

export function wordEndAfter(
  doc: Node,
  from: number,
  to: number,
  words: number,
): number {
  const scan = { left: words, inWord: false, found: to, done: false };
  const wordEnded = (pos: number): boolean => {
    scan.inWord = false;
    scan.left -= 1;
    if (scan.left > 0) return false;
    scan.found = Math.max(from, pos);
    scan.done = true;
    return true;
  };
  doc.nodesBetween(from, to, (node, pos) => {
    if (scan.done) return false;
    if (!node.isText) {
      return !(node.isBlock && scan.inWord && wordEnded(pos));
    }
    const text = node.text ?? "";
    const end = Math.min(to, pos + text.length);
    for (let at = Math.max(from, pos); at < end; at += 1) {
      const space = /\s/.test(text.charAt(at - pos));
      if (scan.inWord && space && wordEnded(at)) break;
      scan.inWord = !space;
    }
    return false;
  });
  return scan.found;
}

export function countWords(doc: Node, from: number, to: number): number {
  return doc.textBetween(from, to, " ", " ").split(/\s+/).filter(Boolean)
    .length;
}

function decorate(doc: Node, reveals: readonly Reveal[]): DecorationSet {
  const decorations = reveals.flatMap((reveal) => [
    Decoration.inline(reveal.shown, reveal.to, { class: "reveal-pending" }),
    Decoration.widget(
      reveal.shown,
      (view) => {
        const element = view.dom.ownerDocument.createElement("span");
        element.className = "reveal-caret";
        element.style.setProperty("--caret-color", reveal.color);
        return element;
      },
      { side: -1, ignoreSelection: true, key: `reveal:${reveal.color}` },
    ),
  ]);
  return DecorationSet.create(doc, decorations);
}

function advance(doc: Node, reveal: Reveal): Reveal {
  const owed = reveal.owed + reveal.wordsPerTick;
  const words = Math.floor(owed);
  if (words === 0) return { ...reveal, owed };
  return {
    ...reveal,
    owed: owed - words,
    shown: wordEndAfter(doc, reveal.shown, reveal.to, words),
  };
}

function mapReveal(mapping: Mapping, reveal: Reveal): Reveal {
  const from = mapping.map(reveal.from, 1);
  const to = Math.max(from, mapping.map(reveal.to, -1));
  const shown = Math.min(to, Math.max(from, mapping.map(reveal.shown, 1)));
  return { ...reveal, from, to, shown };
}

function next(tr: Transaction, previous: RevealState): RevealState {
  const meta: unknown = tr.getMeta(revealKey);
  const change = isChange(meta) ? meta : null;
  if (change === null && !tr.docChanged) return previous;
  let reveals = tr.docChanged
    ? previous.reveals.map((reveal) => mapReveal(tr.mapping, reveal))
    : previous.reveals;
  if (change?.kind === "tick") {
    reveals = reveals.map((reveal) => advance(tr.doc, reveal));
  } else if (change?.kind === "add") {
    const added = change.ranges.map((range) => ({
      ...range,
      shown: range.from,
      color: change.color,
      owed: 0,
      wordsPerTick: Math.max(
        slowestWordsPerTick,
        countWords(tr.doc, range.from, range.to) / revealTicks,
      ),
    }));
    reveals = [...reveals, ...added];
  }
  reveals = reveals.filter((reveal) => reveal.shown < reveal.to);
  if (reveals.length === 0) return empty;
  return { reveals, decorations: decorate(tr.doc, reveals) };
}

export const revealPlugin = new Plugin<RevealState>({
  key: revealKey,
  state: { init: () => empty, apply: next },
  props: {
    decorations: (state) => revealKey.getState(state)?.decorations,
  },
  view(view) {
    const win = view.dom.ownerDocument.defaultView;
    let timer: number | null = null;
    const schedule = (): void => {
      const pending = (revealKey.getState(view.state)?.reveals.length ?? 0) > 0;
      if (!pending || timer !== null || win === null) return;
      timer = win.setTimeout(() => {
        timer = null;
        const tick: RevealChange = { kind: "tick" };
        view.dispatch(view.state.tr.setMeta(revealKey, tick));
      }, revealTickMs);
    };
    return {
      update: schedule,
      destroy() {
        if (timer !== null) win?.clearTimeout(timer);
      },
    };
  },
});

export function addReveal(
  tr: Transaction,
  ranges: readonly RevealRange[],
  color: string,
): Transaction {
  const change: RevealChange = { kind: "add", ranges, color };
  return tr.setMeta(revealKey, change);
}

export function insertedRanges(
  tr: Transaction,
  first: number,
  count: number,
): RevealRange[] {
  const maps = tr.mapping.maps;
  let ranges: RevealRange[] = [];
  for (let index = first; index < first + count; index += 1) {
    const map = maps[index];
    if (map === undefined) break;
    ranges = ranges.map((range) => ({
      from: map.map(range.from, 1),
      to: map.map(range.to, -1),
    }));
    map.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      if (newEnd > newStart) ranges.push({ from: newStart, to: newEnd });
    });
  }
  const rest = tr.mapping.slice(first + count);
  return ranges
    .map((range) => ({
      from: rest.map(range.from, 1),
      to: rest.map(range.to, -1),
    }))
    .filter((range) => range.to > range.from);
}
