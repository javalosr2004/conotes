import type { Node } from "prosemirror-model";
import { Plugin, PluginKey } from "prosemirror-state";
import type { EditorState, PluginView } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import type { EditorView } from "prosemirror-view";
import type { FileLinks } from "../nodes/nodeViews";
import { drawChip, isForChipControl } from "./chip";
import { createDrawInTurn } from "./drawInTurn";
import { outsideText } from "./findMatches";
import type { InlineMatchers, Matcher } from "./matchers";

const matchesPerPage = 1000;
const longestText = 10_000;

interface Block {
  readonly node: Node;
  readonly pos: number;
  readonly text: string;
}

type Change = ReadonlySet<Node> | "matchers" | "redraw";

class Match {
  constructor(readonly text: string) {}
}

const inlineKey = new PluginKey<DecorationSet>("inlineMatches");

function matchOf(decoration: Decoration): Match | null {
  const spec: unknown = decoration.spec;
  return typeof spec === "object" &&
    spec !== null &&
    "match" in spec &&
    spec.match instanceof Match
    ? spec.match
    : null;
}

function matchableText(block: Node): string {
  let text = "";
  block.forEach((node) => {
    const plain = !node.marks.some(
      ({ type }) => type.name === "code" || type.name === "link",
    );
    text += (plain ? node.text : null) ?? outsideText.repeat(node.nodeSize);
  });
  return text;
}

function blocksIn(
  doc: Node,
  from = 0,
  to = doc.content.size,
  wanted: (node: Node) => boolean = () => true,
): Block[] {
  const blocks: Block[] = [];
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true;
    const { size } = node.content;
    if (!node.type.spec.code && size > 0 && size <= longestText && wanted(node))
      blocks.push({ node, pos, text: matchableText(node) });
    return false;
  });
  return blocks;
}

function changedBlocks(before: Node, after: Node): Block[] {
  const start = after.content.findDiffStart(before.content);
  const end = after.content.findDiffEnd(before.content);
  if (start === null || end === null) return [];
  return blocksIn(after, start, Math.max(start, end.a));
}

function stillThere(
  doc: Node,
  shown: readonly Decoration[],
): Set<Match | null> {
  return new Set(
    shown
      .filter(
        (item) =>
          item.from < item.to &&
          doc.textBetween(item.from, item.to) === matchOf(item)?.text,
      )
      .map(matchOf),
  );
}

function touching(set: DecorationSet, state: EditorState): Decoration[] {
  const { from, to } = state.selection;
  return [...set.find(from, from), ...(from === to ? [] : set.find(to, to))];
}

export function inlineMatchesPlugin(
  matchers: InlineMatchers,
  links: Pick<FileLinks, "openLink">,
): Plugin<DecorationSet> {
  const drawInTurn = createDrawInTurn();
  let mounted: EditorView | null = null;

  function chip(
    matcher: Matcher,
    groups: readonly string[],
    from: number,
  ): Decoration[] {
    const [text = ""] = groups;
    const match = new Match(text);
    return [
      Decoration.widget(
        from,
        (view, getPos) =>
          drawChip(view, getPos, matcher, groups, links, drawInTurn),
        {
          match,
          key: JSON.stringify([matcher.id, groups]),
          stopEvent: isForChipControl,
        },
      ),
      Decoration.inline(
        from,
        from + text.length,
        { class: "inline-match-text" },
        { match },
      ),
    ];
  }

  function chipsIn({ text, pos }: Block): Decoration[] | null {
    const chips: Decoration[] = [];
    const taken: { from: number; to: number }[] = [];
    for (const matcher of matchers.list()) {
      const found = matcher.known(text);
      if (found === undefined) return null;
      for (const { at, groups } of found) {
        const to = at + (groups[0] ?? "").length;
        if (taken.some((other) => at < other.to && other.from < to)) continue;
        taken.push({ from: at, to });
        chips.push(...chip(matcher, groups, pos + 1 + at));
      }
    }
    return chips;
  }

  function redecorate(
    doc: Node,
    set: DecorationSet,
    blocks: readonly Block[],
  ): DecorationSet {
    const added: Decoration[] = [];
    const dropped: Decoration[] = [];
    for (const block of blocks) {
      const shown = set.find(block.pos, block.pos + block.node.nodeSize);
      const next = chipsIn(block);
      if (next === null) {
        const kept = stillThere(doc, shown);
        dropped.push(...shown.filter((item) => !kept.has(matchOf(item))));
      } else {
        dropped.push(...shown);
        added.push(...next);
      }
    }
    const left = set.remove(dropped);
    if (added.length === 0) return left;
    const room = Math.max(0, matchesPerPage * 2 - left.find().length);
    return left.add(doc, added.slice(0, room));
  }

  function watch(view: EditorView): PluginView {
    mounted = view;
    const waiting = new Set<Block>();
    let learning = false;
    const send = (change: Change): void => {
      if (!view.isDestroyed) {
        view.dispatch(view.state.tr.setMeta(inlineKey, change));
      }
    };
    const settled = async (): Promise<void> => {
      while (!view.isDestroyed && view.composing) {
        await new Promise((done) => setTimeout(done, 100));
      }
    };
    const learnWaiting = async (): Promise<void> => {
      if (learning) return;
      learning = true;
      while (waiting.size > 0 && !view.isDestroyed) {
        const blocks = [...waiting];
        waiting.clear();
        const texts = blocks.map((block) => block.text);
        await Promise.all(matchers.list().map((item) => item.learn(texts)));
        await settled();
        send(new Set(blocks.map((block) => block.node)));
      }
      learning = false;
    };
    const ask = (blocks: readonly Block[]): void => {
      for (const block of blocks) {
        if (chipsIn(block) === null) waiting.add(block);
      }
      void learnWaiting();
    };
    const askAll = (): void => {
      if (matchers.list().length > 0) ask(blocksIn(view.state.doc));
    };
    const stop = matchers.subscribe(() => {
      send("matchers");
      askAll();
    });
    askAll();
    redrawSoon(view);
    return {
      update(_view, before) {
        if (matchers.list().length === 0 || before.doc === view.state.doc) {
          return;
        }
        ask(changedBlocks(before.doc, view.state.doc));
      },
      destroy() {
        stop();
        waiting.clear();
        mounted = null;
      },
    };
  }

  function redrawSoon(view: EditorView): void {
    setTimeout(() => {
      if (view.isDestroyed) return;
      const set = inlineKey.getState(view.state);
      if (set === undefined || touching(set, view.state).length === 0) return;
      view.dispatch(view.state.tr.setMeta(inlineKey, "redraw"));
    }, 0);
  }

  return new Plugin<DecorationSet>({
    key: inlineKey,
    state: {
      init: (_config, { doc }) =>
        redecorate(doc, DecorationSet.empty, blocksIn(doc)),
      apply(tr, set, before) {
        const change: unknown = tr.getMeta(inlineKey);
        if (change === "matchers") {
          return redecorate(tr.doc, DecorationSet.empty, blocksIn(tr.doc));
        }
        if (change instanceof Set) {
          const isLearned = (node: Node) => change.has(node);
          return redecorate(
            tr.doc,
            set,
            blocksIn(tr.doc, 0, tr.doc.content.size, isLearned),
          );
        }
        if (!tr.docChanged || matchers.list().length === 0) return set;
        return redecorate(
          tr.doc,
          set.map(tr.mapping, tr.doc),
          changedBlocks(before.doc, tr.doc),
        );
      },
    },
    view: watch,
    props: {
      decorations(state) {
        const set = inlineKey.getState(state) ?? DecorationSet.empty;
        if (mounted?.hasFocus() !== true) return set;
        return set.remove(touching(set, state));
      },
      handleDOMEvents: {
        focus: (view) => {
          redrawSoon(view);
        },
        blur: (view) => {
          redrawSoon(view);
        },
      },
    },
  });
}
