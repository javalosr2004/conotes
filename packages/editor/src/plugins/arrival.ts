import { Plugin, PluginKey } from "prosemirror-state";
import type { Transaction } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { blockIds } from "./blockIds";

export const arrivalTime = 600;

interface Arrival {
  className: "arriving-block" | "arriving-section";
  at: number;
}

interface ArrivalState {
  arrivals: ReadonlyMap<string, Arrival>;
  decorations: DecorationSet;
}

const arrivalKey = new PluginKey<ArrivalState>("arrival");

export function markRemote(tr: Transaction): Transaction {
  return tr.setMeta(arrivalKey, true);
}

const empty: ArrivalState = {
  arrivals: new Map(),
  decorations: DecorationSet.empty,
};

export const arrivalPlugin = new Plugin<ArrivalState>({
  key: arrivalKey,
  state: {
    init: () => empty,
    apply(tr, previous, oldState, newState) {
      const arrivals = new Map(
        [...previous.arrivals].filter(
          ([, arrival]) => tr.time - arrival.at < arrivalTime,
        ),
      );
      if (tr.getMeta(arrivalKey) === true) {
        const before = new Set(blockIds(oldState));
        const added = blockIds(newState).filter((id) => !before.has(id));
        const className =
          added.length > 1 ? "arriving-section" : "arriving-block";
        for (const id of added) arrivals.set(id, { className, at: tr.time });
      }
      if (arrivals.size === 0)
        return previous.arrivals.size === 0 ? previous : empty;
      const ids = blockIds(newState);
      const decorations: Decoration[] = [];
      tr.doc.forEach((child, offset, index) => {
        const arrival = arrivals.get(ids[index] ?? "");
        if (arrival !== undefined) {
          decorations.push(
            Decoration.node(offset, offset + child.nodeSize, {
              class: arrival.className,
            }),
          );
        }
      });
      return {
        arrivals,
        decorations: DecorationSet.create(tr.doc, decorations),
      };
    },
  },
  props: {
    decorations: (state) => arrivalKey.getState(state)?.decorations,
  },
});
