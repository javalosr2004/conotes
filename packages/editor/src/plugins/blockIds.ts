import type { Node } from "prosemirror-model";
import { Plugin, PluginKey } from "prosemirror-state";
import type { EditorState, Transaction } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";

interface BlockIdState {
  ids: readonly string[];
  next: number;
  decorations: DecorationSet;
}

const blockIdKey = new PluginKey<BlockIdState>("blockIds");

function decorate(doc: Node, ids: readonly string[]): DecorationSet {
  const decorations: Decoration[] = [];
  doc.forEach((child, offset, index) => {
    const id = ids[index];
    if (id !== undefined) {
      decorations.push(
        Decoration.node(offset, offset + child.nodeSize, {
          "data-block-id": id,
        }),
      );
    }
  });
  return DecorationSet.create(doc, decorations);
}

function fresh(doc: Node): BlockIdState {
  const ids = Array.from(
    { length: doc.childCount },
    (_, index) => `b${index + 1}`,
  );
  return { ids, next: ids.length + 1, decorations: decorate(doc, ids) };
}

function carried(tr: Transaction, previous: BlockIdState): BlockIdState {
  const byStart = new Map<number, string>();
  tr.before.forEach((_child, offset, index) => {
    const id = previous.ids[index];
    const mapped = tr.mapping.mapResult(offset, 1);
    if (id === undefined) return;
    if (!mapped.deletedAfter || !byStart.has(mapped.pos)) {
      byStart.set(mapped.pos, id);
    }
  });
  let next = previous.next;
  const used = new Set<string>();
  const ids: string[] = [];
  tr.doc.forEach((_child, offset) => {
    const id = byStart.get(offset);
    if (id !== undefined && !used.has(id)) {
      used.add(id);
      ids.push(id);
    } else {
      ids.push(`b${next}`);
      next += 1;
    }
  });
  return { ids, next, decorations: decorate(tr.doc, ids) };
}

export const blockIdsPlugin = new Plugin<BlockIdState>({
  key: blockIdKey,
  state: {
    init: (_config, state) => fresh(state.doc),
    apply: (tr, previous) => (tr.docChanged ? carried(tr, previous) : previous),
  },
  props: {
    decorations: (state) => blockIdKey.getState(state)?.decorations,
  },
});

export function blockIds(state: EditorState): readonly string[] {
  return blockIdKey.getState(state)?.ids ?? [];
}
