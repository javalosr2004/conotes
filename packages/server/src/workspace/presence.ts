import type { ServerMessage } from "@conotes/protocol";
import { Mapping } from "prosemirror-transform";
import type { Step } from "prosemirror-transform";

type PresenceMessage = Extract<ServerMessage, { type: "presence.changed" }>;
type Peer = PresenceMessage["peers"][number];
type Selection = Peer["selection"];

const colors = [
  "#5b82a6",
  "#5d8f72",
  "#a8844c",
  "#8d6b94",
  "#a6685b",
  "#4f8f96",
  "#7f8a52",
  "#966d7e",
];

function colorFor(clientId: string): string {
  let hash = 0;
  for (const char of clientId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return colors[hash % colors.length] ?? "#5b82a6";
}

export function mapSelection(
  selection: Selection,
  mapping: Mapping | null,
): Selection {
  if (selection === null || mapping === null) return null;
  return {
    anchor: mapping.map(selection.anchor),
    head: mapping.map(selection.head, 1),
  };
}

export class Presence {
  private readonly pages = new Map<string, Map<string, Peer>>();

  update(
    pageId: string,
    peer: { clientId: string; name: string; turnId?: string },
    selection: Selection,
  ): PresenceMessage {
    const peers = this.pages.get(pageId) ?? new Map<string, Peer>();
    peers.set(peer.clientId, {
      clientId: peer.clientId,
      name: peer.name,
      color: colorFor(peer.clientId),
      agent: peer.turnId !== undefined,
      ...(peer.turnId === undefined ? {} : { turnId: peer.turnId }),
      selection,
    });
    this.pages.set(pageId, peers);
    return this.message(pageId);
  }

  moved(pageId: string, steps: readonly Step[]): void {
    const mapping = new Mapping(steps.map((step) => step.getMap()));
    for (const peer of this.pages.get(pageId)?.values() ?? []) {
      peer.selection = mapSelection(peer.selection, mapping);
    }
  }

  remove(clientId: string, pageId: string | null = null): PresenceMessage[] {
    const changed: PresenceMessage[] = [];
    for (const [id, peers] of this.pages) {
      if (pageId !== null && id !== pageId) continue;
      if (!peers.delete(clientId)) continue;
      changed.push(this.message(id));
      if (peers.size === 0) this.pages.delete(id);
    }
    return changed;
  }

  of(pageId: string): PresenceMessage | null {
    return this.pages.has(pageId) ? this.message(pageId) : null;
  }

  all(): PresenceMessage[] {
    return [...this.pages.keys()].map((pageId) => this.message(pageId));
  }

  private message(pageId: string): PresenceMessage {
    return {
      v: 1,
      type: "presence.changed",
      pageId,
      peers: [...(this.pages.get(pageId)?.values() ?? [])],
    };
  }
}
