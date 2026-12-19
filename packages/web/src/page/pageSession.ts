import type {
  EditorHandle,
  EditorSnapshot,
  Peer,
  RemoteImages,
  StepOrigin,
} from "@conotes/editor";
import type { ServerMessage, ThreadView } from "@conotes/protocol";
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
  edit?(id: string): void;
  selection?(id: string): void;
  titleOf: (pageId: string) => string;
  titleFixed?: (pageId: string) => boolean;
  rename: (pageId: string, title: string) => void;
  mountApp?:
    ((frame: HTMLIFrameElement, url: string) => () => void) | undefined;
  watchFileUrl: (
    pageId: string,
    href: string,
    show: (url: string) => void,
  ) => () => void;
  watchPageIcon: (
    pageId: string,
    href: string,
    show: (icon: string | null) => void,
  ) => () => void;
  remoteImages: RemoteImages;
  openLink: (pageId: string, href: string) => void;
  takeFiles?(pageId: string, files: readonly File[]): boolean;
  describeTurn: (turnId: string) => TurnLabel | null;
  showThread: (pageId: string, threadId: string) => void;
  readOnly: (pageId: string) => boolean;
}

const shortTitleLength = 24;

function shortTitle(title: string): string {
  return title.length <= shortTitleLength
    ? title
    : `${title.slice(0, shortTitleLength - 1).trimEnd()}…`;
}

export interface TurnLabel {
  agent: string;
  chat: string | null;
}

export interface PageSession {
  pageId: string;
  place: HTMLElement;
  state: Store<PageState>;
  receive: (message: ServerMessage) => void;
  subscribe: () => void;
  showTitle: (title: string) => void;
  refreshAccess: () => void;
  destroy: () => void;
}

const presenceDelayMs = 60;
const agentColor = "var(--agent)";

type PresenceMessage = Extract<ServerMessage, { type: "presence.changed" }>;
type StepsMessage = Extract<ServerMessage, { type: "page.steps" }>;

function originOf(message: StepsMessage): StepOrigin {
  return {
    ...(message.turnId === undefined ? {} : { turnId: message.turnId }),
    ...(message.editId === undefined ? {} : { editId: message.editId }),
  };
}

function highlightOf(thread: ThreadView): { from: number; to: number } | null {
  return thread.resolved ? null : thread.range;
}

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
  let readOnly = links.readOnly(pageId);
  let peers: readonly Peer[] = [];
  let agentPeers: PresenceMessage["peers"] = [];
  let catchingUp = false;
  let sentSelection = "null";
  let presenceTimer: ReturnType<typeof setTimeout> | null = null;
  let unsentMentions: { mentionId: string; text: string }[] = [];

  const sendPresence = (): void => {
    presenceTimer = null;
    if (editor === null || editor.hasPending() || !transport.isOpen()) return;
    const selection = state.get().snapshot?.selection ?? null;
    const key = JSON.stringify(selection);
    if (key === sentSelection) return;
    sentSelection = key;
    const version = editor.version();
    transport.send({ type: "presence.update", pageId, version, selection });
  };

  const sendMentions = (): void => {
    if (editor === null || editor.hasPending() || !transport.isOpen()) return;
    for (const mention of unsentMentions) {
      transport.send({ type: "mention.send", pageId, ...mention });
    }
    unsentMentions = [];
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
    readOnly = links.readOnly(pageId);
    const created = mount(place, {
      doc,
      version,
      readOnly,
      clientId: transport.clientId,
      title: links.titleOf(pageId),
      titleFixed: links.titleFixed?.(pageId) === true,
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
      onEdit: () => links.edit?.(pageId),
      onSelection: () => links.selection?.(pageId),
      onTitleChange: (title) => {
        links.rename(pageId, title);
      },
      onOpenLink: (href) => {
        links.openLink(pageId, href);
      },
      onFiles: (files) => links.takeFiles?.(pageId, files) === true,
      onThreadClick: (threadId) => {
        links.showThread(pageId, threadId);
      },
      onSendMention: (mentionId, text) => {
        unsentMentions.push({ mentionId, text: text.slice(0, 20_000) });
        sendMentions();
      },
      mountApp: links.mountApp,
      watchFileUrl: (href, show) => links.watchFileUrl(pageId, href, show),
      watchPageIcon: (href, show) => links.watchPageIcon(pageId, href, show),
      remoteImages: links.remoteImages,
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
      editor.receiveSteps(message.steps, message.clientId, originOf(message));
      sendMentions();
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
  const namePeers = (message: PresenceMessage): Peer[] =>
    message.peers
      .filter((peer) => peer.clientId !== transport.clientId)
      .map((peer) => {
        const turn =
          peer.turnId === undefined ? null : links.describeTurn(peer.turnId);
        const chat = turn?.chat ?? null;
        return chat === null
          ? peer
          : { ...peer, name: `${peer.name} · ${shortTitle(chat)}` };
      });

  const showThreads = (message: ServerMessage): void => {
    if (message.type === "threads.listed") {
      editor?.setThreads(
        message.threads.flatMap((thread) => {
          const range = highlightOf(thread);
          return range === null ? [] : [{ id: thread.id, ...range }];
        }),
      );
    } else if (message.type === "thread.changed") {
      const range = highlightOf(message.thread);
      editor?.setThread(
        message.thread.id,
        range === null ? null : { id: message.thread.id, ...range },
      );
      const { card } = state.get().comments;
      if (card?.kind === "thread" && card.threadId === message.thread.id) {
        editor?.endComment();
      }
    }
  };

  const showPreview = (message: ServerMessage): void => {
    if (message.type === "preview.started") {
      const turn = links.describeTurn(message.turnId);
      const agent = turn?.agent ?? "An agent";
      const peer = agentPeers.find((item) => item.turnId === message.turnId);
      editor?.startPreview({
        editId: message.editId,
        from: message.from,
        to: message.to,
        label:
          turn?.chat == null
            ? `${agent} is writing`
            : `${agent} is writing · ${shortTitle(turn.chat)}`,
        color: peer?.color ?? agentColor,
      });
    } else if (message.type === "preview.text") {
      editor?.previewText(message.editId, message.delta);
    } else if (message.type === "preview.ended") {
      editor?.endPreview(message.editId);
    }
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
        sendMentions();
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
        agentPeers = message.peers.filter((peer) => peer.agent);
        peers = namePeers(message);
        editor?.setPeers(peers);
      } else if (message.type.startsWith("preview.")) {
        showPreview(message);
      } else {
        state.update((page) => reducePage(page, message));
        showThreads(message);
      }
    },
    showTitle: (title) => {
      editor?.setTitle(title);
    },
    refreshAccess: () => {
      if (editor === null || links.readOnly(pageId) === readOnly) return;
      editor.destroy();
      editor = null;
      state.update((page) => ({ ...page, editor: null }));
      if (transport.isOpen()) subscribe();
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
