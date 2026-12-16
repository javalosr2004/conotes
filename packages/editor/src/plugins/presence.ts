import type { Node } from "prosemirror-model";
import { Plugin, PluginKey, Selection } from "prosemirror-state";
import type { EditorState, Transaction } from "prosemirror-state";
import type { Mapping } from "prosemirror-transform";
import { Decoration, DecorationSet } from "prosemirror-view";

export interface Peer {
  clientId: string;
  name: string;
  color: string;
  agent: boolean;
  selection: { anchor: number; head: number } | null;
}

interface PresenceState {
  peers: readonly Peer[];
  decorations: DecorationSet;
}

const presenceKey = new PluginKey<PresenceState>("presence");

function clamp(pos: number, doc: Node): number {
  return Math.max(0, Math.min(pos, doc.content.size));
}

function caretAt(doc: Node, pos: number): number | null {
  const $pos = doc.resolve(pos);
  if ($pos.depth === 0 || $pos.parent.inlineContent) return pos;
  const near =
    Selection.findFrom($pos, -1, true) ?? Selection.findFrom($pos, 1, true);
  return near?.head ?? null;
}

function caretWidget(peer: Peer): (view: { dom: HTMLElement }) => HTMLElement {
  return (view) => {
    const doc = view.dom.ownerDocument;
    const caret = doc.createElement("span");
    caret.className = peer.agent ? "remote-caret is-agent" : "remote-caret";
    caret.dataset.clientId = peer.clientId;
    caret.style.setProperty("--caret-color", peer.color);
    const label = doc.createElement("span");
    label.className = "remote-caret-label";
    label.textContent = peer.name;
    caret.append(label);
    return caret;
  };
}

function decorate(doc: Node, peers: readonly Peer[]): DecorationSet {
  const decorations: Decoration[] = [];
  for (const peer of peers) {
    if (peer.selection === null) continue;
    const anchor = clamp(peer.selection.anchor, doc);
    const head = clamp(peer.selection.head, doc);
    const from = Math.min(anchor, head);
    const to = Math.max(anchor, head);
    if (from < to) {
      decorations.push(
        Decoration.inline(from, to, {
          class: "remote-selection",
          style: `background-color: ${peer.color}33`,
        }),
      );
    }
    const caret = caretAt(doc, head);
    if (caret === null) continue;
    decorations.push(
      Decoration.widget(caret, caretWidget(peer), {
        key: `${peer.clientId}:${peer.name}:${peer.color}:${String(peer.agent)}`,
        side: 1,
        ignoreSelection: true,
      }),
    );
  }
  return DecorationSet.create(doc, decorations);
}

function isPeer(value: unknown): value is Peer {
  if (typeof value !== "object" || value === null) return false;
  return (
    "clientId" in value &&
    typeof value.clientId === "string" &&
    "name" in value &&
    typeof value.name === "string" &&
    "color" in value &&
    typeof value.color === "string" &&
    "agent" in value &&
    typeof value.agent === "boolean" &&
    "selection" in value &&
    (value.selection === null || typeof value.selection === "object")
  );
}

export function mapPeers(mapping: Mapping, peers: readonly Peer[]): Peer[] {
  return peers.map((peer) =>
    peer.selection === null
      ? peer
      : {
          ...peer,
          selection: {
            anchor: mapping.map(peer.selection.anchor),
            head: mapping.map(peer.selection.head, 1),
          },
        },
  );
}

export function presencePlugin(ownClientId: string): Plugin<PresenceState> {
  return new Plugin<PresenceState>({
    key: presenceKey,
    state: {
      init: () => ({ peers: [], decorations: DecorationSet.empty }),
      apply(tr, previous) {
        const replaced: unknown = tr.getMeta(presenceKey);
        if (Array.isArray(replaced)) {
          const peers = replaced
            .filter(isPeer)
            .filter((peer) => peer.clientId !== ownClientId);
          return { peers, decorations: decorate(tr.doc, peers) };
        }
        if (!tr.docChanged) return previous;
        const peers = mapPeers(tr.mapping, previous.peers);
        return { peers, decorations: decorate(tr.doc, peers) };
      },
    },
    props: {
      decorations: (state) => presenceKey.getState(state)?.decorations,
    },
  });
}

export function setPeers(tr: Transaction, peers: readonly Peer[]): Transaction {
  return tr.setMeta(presenceKey, peers);
}

export function peerHead(state: EditorState, clientId: string): number | null {
  const peer = presenceKey
    .getState(state)
    ?.peers.find((candidate) => candidate.clientId === clientId);
  if (peer?.selection == null) return null;
  return clamp(peer.selection.head, state.doc);
}

export function hasPeer(state: EditorState, clientId: string): boolean {
  return (
    presenceKey
      .getState(state)
      ?.peers.some((peer) => peer.clientId === clientId) ?? false
  );
}

export function peerColor(state: EditorState, clientId: string): string | null {
  return (
    presenceKey
      .getState(state)
      ?.peers.find((peer) => peer.clientId === clientId)?.color ?? null
  );
}
