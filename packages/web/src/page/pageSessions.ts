import type { ServerMessage } from "@conotes/protocol";
import { createStore } from "../state/store";
import type { Store } from "../state/store";
import type { MountEditor } from "./editorBoundary";
import { createPageSession } from "./pageSession";
import type { PageLinks, PageSession, PageTransport } from "./pageSession";
import { pageIdOf } from "./pageState";

export interface PageSessions {
  sessions: Store<ReadonlyMap<string, PageSession>>;
  retain: (pageIds: readonly string[]) => void;
  hasUnsaved: () => boolean;
  whenSaved: (run: () => void) => () => void;
  receive: (message: ServerMessage) => void;
  resubscribe: () => void;
  showTitles: () => void;
  refreshAccess: () => void;
}

export function createPageSessions(
  transport: PageTransport,
  links: PageLinks,
  mount: MountEditor,
  warmLimit: number,
): PageSessions {
  const sessions = createStore<ReadonlyMap<string, PageSession>>(new Map());

  const hasUnsaved = (): boolean =>
    [...sessions.get().values()].some(
      (session) => session.state.get().editor?.hasPending() === true,
    );
  let waiting: (() => void) | null = null;

  return {
    sessions,
    retain: (pageIds) => {
      const warm = new Set(pageIds.slice(0, warmLimit));
      const current = sessions.get();
      const next = new Map<string, PageSession>();
      for (const [pageId, session] of current) {
        if (warm.has(pageId) || session.state.get().editor?.hasPending()) {
          next.set(pageId, session);
        } else {
          session.destroy();
        }
      }
      for (const pageId of warm) {
        if (next.has(pageId)) continue;
        const session = createPageSession(pageId, transport, links, mount);
        next.set(pageId, session);
        if (transport.isOpen()) session.subscribe();
      }
      const changed =
        next.size !== current.size ||
        [...next.keys()].some((pageId) => !current.has(pageId));
      if (changed) sessions.update(() => next);
    },
    hasUnsaved,
    whenSaved: (run) => {
      waiting = null;
      if (hasUnsaved()) waiting = run;
      else run();
      return () => {
        if (waiting === run) waiting = null;
      };
    },
    receive: (message) => {
      const pageId = pageIdOf(message);
      if (pageId !== null) sessions.get().get(pageId)?.receive(message);
      if (waiting === null || hasUnsaved()) return;
      const run = waiting;
      waiting = null;
      run();
    },
    resubscribe: () => {
      for (const session of sessions.get().values()) session.subscribe();
    },
    refreshAccess: () => {
      for (const session of sessions.get().values()) session.refreshAccess();
    },
    showTitles: () => {
      for (const session of sessions.get().values()) {
        session.showTitle(links.titleOf(session.pageId));
      }
    },
  };
}
