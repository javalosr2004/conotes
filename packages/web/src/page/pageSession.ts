import type { EditorHandle, EditorSnapshot, Peer } from "@conotes/editor";
import type { ServerMessage } from "@conotes/protocol";
import type { OutgoingMessage } from "../connection/messages";
import { createStore } from "../state/store";
import type { Store } from "../state/store";
import type { MountEditor } from "./editorBoundary";
import { emptyPage, reducePage } from "./pageState";
import type { DocJson, PageState } from "./pageState";

export interface PageTransport {
  clientId: string;
  send: (message: OutgoingMessage) => void;
  isOpen: () => boolean;
}

export interface PageLinks {
  titleOf: (pageId: string) => string;
  rename: (pageId: string, title: string) => void;
  fileUrl: (pageId: string, href: string) => string;
  openLink: (pageId: string, href: string) => void;
}

export interface PageSession {
  pageId: string;
  place: HTMLElement;
  state: Store<PageState>;
  receive: (message: ServerMessage) => void;
  subscribe: () => void;
  showTitle: (title: string) => void;
  destroy: () => void;
}

const presenceDelayMs = 60;

export function createPageSession(
  pageId: string,
  transport: PageTransport,
  links: PageLinks,
  mount: MountEditor,
): PageSession {
  const place = document.createElement("div");
  place.className = "page-editor";
  const state = createStore(emptyPage);
  let editor: EditorHandle | null = null;
  let peers: readonly Peer[] = [];
  let catchingUp = false;
  let sentSelection = "null";
  let presenceTimer: ReturnType<typeof setTimeout> | null = null;

  const sendPresence = (): void => {
    presenceTimer = null;
    const selection = state.get().snapshot?.selection ?? null;
    const key = JSON.stringify(selection);
    if (key === sentSelection || !transport.isOpen()) return;
    sentSelection = key;
    transport.send({ type: "presence.update", pageId, selection });
  };

  const onChange = (snapshot: EditorSnapshot): void => {
    state.update((page) => ({ ...page, snapshot }));
    presenceTimer ??= setTimeout(sendPresence, presenceDelayMs);
  };

  const subscribe = (): void => {
    transport.send({
      type: "page.subscribe",
      pageId,
      ...(editor === null ? {} : { version: editor.version() }),
    });
    editor?.resendSteps();
  };

  const open = (doc: DocJson, version: number): void => {
    const created = mount(place, {
      doc,
      version,
      clientId: transport.clientId,
      title: links.titleOf(pageId),
      onSteps: (batch) => {
        if (!transport.isOpen()) return;
        transport.send({
          type: "page.steps",
          pageId,
          version: batch.version,
          clientId: transport.clientId,
          steps: batch.steps,
        });
      },
      onChange,
      onTitleChange: (title) => {
        links.rename(pageId, title);
      },
      onOpenLink: (href) => {
        links.openLink(pageId, href);
      },
      fileUrl: (href) => links.fileUrl(pageId, href),
    });
    created.setPeers(peers);
    editor = created;
    state.update((page) => ({ ...page, editor: created }));
  };

  const receiveSteps = (
    message: Extract<ServerMessage, { type: "page.steps" }>,
  ): void => {
    if (editor === null) return;
    const version = editor.version();
    if (message.version === version) {
      catchingUp = false;
      editor.receiveSteps(message.steps, message.clientId);
    } else if (message.version > version && !catchingUp) {
      catchingUp = true;
      subscribe();
    }
  };

  const trackFocus = (event: FocusEvent): void => {
    const target =
      event.type === "focusin" ? event.target : event.relatedTarget;
    const proseFocused =
      target instanceof Element &&
      place.contains(target) &&
      target.closest(".conotes-prose") !== null;
    state.update((page) =>
      page.proseFocused === proseFocused ? page : { ...page, proseFocused },
    );
  };
  place.addEventListener("focusin", trackFocus);
  place.addEventListener("focusout", trackFocus);

  return {
    pageId,
    place,
    state,
    subscribe,
    receive: (message) => {
      if (message.type === "page.snapshot") {
        catchingUp = false;
        if (editor === null) open(message.doc, message.version);
        else editor.rebase(message.doc, message.version);
      } else if (message.type === "page.steps") {
        receiveSteps(message);
      } else if (
        message.type === "error" &&
        message.code === "not-subscribed" &&
        !catchingUp
      ) {
        catchingUp = true;
        subscribe();
      } else if (message.type === "presence.changed") {
        peers = message.peers.filter(
          (peer) => peer.clientId !== transport.clientId,
        );
        editor?.setPeers(peers);
      } else {
        state.update((page) => reducePage(page, message));
      }
    },
    showTitle: (title) => {
      editor?.setTitle(title);
    },
    destroy: () => {
      if (presenceTimer !== null) clearTimeout(presenceTimer);
      place.removeEventListener("focusin", trackFocus);
      place.removeEventListener("focusout", trackFocus);
      editor?.destroy();
      place.remove();
      if (transport.isOpen()) {
        transport.send({ type: "page.unsubscribe", pageId });
      }
    },
  };
}
