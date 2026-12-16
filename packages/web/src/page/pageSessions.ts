import type { StepJson } from "@conotes/protocol";
import type { IncomingMessage, OutgoingMessage } from "../connection/messages";
import { createStore } from "../state/store";
import type { Store } from "../state/store";
import { emptyPage, pageIdOf, recordSent, reducePage } from "./pageState";
import type { PageState } from "./pageState";

export interface PageSessionsTransport {
  clientId: string;
  send: (message: OutgoingMessage) => void;
  isOpen: () => boolean;
}

export interface PageSessions {
  sessions: Store<ReadonlyMap<string, Store<PageState>>>;
  retain: (pageIds: readonly string[]) => void;
  receive: (message: IncomingMessage) => void;
  resubscribe: () => void;
  sendSteps: (pageId: string, steps: readonly StepJson[]) => void;
}

export function createPageSessions(
  transport: PageSessionsTransport,
  warmLimit: number,
): PageSessions {
  const sessions = createStore<ReadonlyMap<string, Store<PageState>>>(
    new Map(),
  );

  const subscribe = (pageId: string, page: PageState): void => {
    transport.send({ type: "page.subscribe", pageId });
    if (page.unconfirmed.length > 0) {
      transport.send({
        type: "page.steps",
        pageId,
        version: page.version,
        clientId: transport.clientId,
        steps: [...page.unconfirmed],
      });
    }
  };

  return {
    sessions,
    retain: (pageIds) => {
      const warm = new Set(pageIds.slice(0, warmLimit));
      const current = sessions.get();
      const next = new Map<string, Store<PageState>>();
      for (const [pageId, store] of current) {
        if (warm.has(pageId) || store.get().unconfirmed.length > 0) {
          next.set(pageId, store);
        } else if (transport.isOpen()) {
          transport.send({ type: "page.unsubscribe", pageId });
        }
      }
      for (const pageId of warm) {
        if (next.has(pageId)) continue;
        next.set(pageId, createStore(emptyPage));
        if (transport.isOpen()) subscribe(pageId, emptyPage);
      }
      const changed =
        next.size !== current.size ||
        [...next.keys()].some((pageId) => !current.has(pageId));
      if (changed) sessions.update(() => next);
    },
    receive: (message) => {
      const pageId = pageIdOf(message);
      if (pageId === null) return;
      sessions
        .get()
        .get(pageId)
        ?.update((page) => reducePage(page, message, transport.clientId));
    },
    resubscribe: () => {
      for (const [pageId, store] of sessions.get()) {
        subscribe(pageId, store.get());
      }
    },
    sendSteps: (pageId, steps) => {
      const store = sessions.get().get(pageId);
      if (store === undefined || steps.length === 0) return;
      const before = store.get();
      store.update((page) => recordSent(page, steps));
      if (!transport.isOpen()) return;
      transport.send({
        type: "page.steps",
        pageId,
        version: before.version + before.unconfirmed.length,
        clientId: transport.clientId,
        steps: [...steps],
      });
    },
  };
}
