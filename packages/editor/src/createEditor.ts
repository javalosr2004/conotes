import { parseMarkdown, schema } from "@conotes/core";
import type { CommentAnchor, StepJson } from "@conotes/protocol";
import { dropCursor } from "prosemirror-dropcursor";
import { gapCursor } from "prosemirror-gapcursor";
import { history } from "prosemirror-history";
import { Slice } from "prosemirror-model";
import { EditorState, Selection } from "prosemirror-state";
import type { Plugin, Transaction } from "prosemirror-state";
import { Mapping } from "prosemirror-transform";
import { EditorView } from "prosemirror-view";
import { getVersion, sendableSteps } from "prosemirror-collab";
import { createAgentEdits } from "./agentEdits";
import type { PreviewStart, StepOrigin } from "./agentEdits";
import {
  applySteps,
  collabPlugin,
  createOutbox,
  rebaseLocalSteps,
  stepsOf,
} from "./collab/collabClient";
import type { StepBatch } from "./collab/collabClient";
import {
  editorCommands,
  headingsOf,
  snapshotOf,
} from "./commands/editorCommands";
import type {
  EditorCommand,
  EditorSnapshot,
  Heading,
} from "./commands/editorCommands";
import { setLink } from "./commands/marks";
import { markdownInputRules } from "./input/inputRules";
import { editorKeymaps } from "./input/keymap";
import { createMarkViews, createNodeViews } from "./nodes/nodeViews";
import { noRemoteImages } from "./nodes/image/remoteImage";
import type { RemoteImages } from "./nodes/image/remoteImage";
import { drawnBlockEditing } from "./nodes/codeBlock/drawnBlockView";
import { cardSlotPlugin, setCardSlot } from "./plugins/cardSlot";
import type { CardSlot } from "./plugins/cardSlot";
import { authorTableEditing } from "./nodes/table/tableEditing";
import { tableCaretPlugin } from "./nodes/table/tableView";
import { blockSelectionPlugin, blocksInBox } from "./plugins/blockSelection";
import type { Box } from "./plugins/blockSelection";
import { togglePlugin } from "./nodes/toggle/toggle";
import { arrivalPlugin } from "./plugins/arrival";
import { blockIdsPlugin } from "./plugins/blockIds";
import {
  commentHighlightsPlugin,
  setActiveHighlight,
  setDraftHighlight,
  setHighlight,
  setHighlights,
} from "./plugins/commentHighlights";
import type { HighlightRange } from "./plugins/commentHighlights";
import { pageFollower } from "./plugins/following";
import { placeholderPlugin } from "./plugins/placeholder";
import {
  hasPeer,
  mapPeers,
  peerHead,
  presencePlugin,
  setPeers,
} from "./plugins/presence";
import type { Peer } from "./plugins/presence";
import { previewPlugin } from "./plugins/preview";
import { revealPlugin } from "./plugins/reveal";
import { selectionAnchor } from "./plugins/selectionAnchor";
import { highlightRect, selectionRect } from "./view/rects";
import type { Rect } from "./view/rects";
import { pastedMentionsPlugin } from "./plugins/pastedMentions";
import { pendingMentionsPlugin, waitToSend } from "./plugins/pendingMentions";
import {
  closeMention,
  closeSlash,
  mentionPlugin,
  mentionTrigger,
  slashPlugin,
  slashTrigger,
} from "./plugins/textTriggers";
import { clipboardSerializer } from "./schema/domSpecs";
import { domParser } from "./schema/domParser";
import { createTitleField } from "./title/titleField";

export interface EditorOptions {
  doc: unknown;
  version: number;
  clientId: string;
  title: string;
  onSteps: (batch: StepBatch) => void;
  onChange?: (snapshot: EditorSnapshot) => void;
  onTitleChange?: (title: string) => void;
  onOpenLink?: (href: string) => void;
  onFollowChange?: (clientId: string | null) => void;
  onKeyDown?: (event: KeyboardEvent) => boolean;
  onThreadClick?: (threadId: string) => void;
  onSendMention?: (mentionId: string) => void;
  watchFileUrl?: (href: string, show: (url: string) => void) => () => void;
  watchPageIcon?: (
    href: string,
    show: (icon: string | null) => void,
  ) => () => void;
  remoteImages?: RemoteImages;
  readOnly?: boolean;
}

export interface EditorHandle {
  receiveSteps(
    steps: readonly StepJson[],
    clientId: string,
    origin?: StepOrigin,
  ): void;
  resendSteps(): void;
  version(): number;
  hasPending(): boolean;
  rebase(doc: unknown, version: number): void;
  setPeers(peers: readonly Peer[]): void;
  setThreads(ranges: readonly HighlightRange[]): void;
  setThread(id: string, range: HighlightRange | null): void;
  setActiveThread(threadId: string | null): void;
  selectionAnchor(): CommentAnchor | null;
  startComment(): CommentAnchor | null;
  endComment(): void;
  threadRect(threadId: string): Rect | null;
  showCardIn(slot: CardSlot | null): void;
  startPreview(preview: PreviewStart): void;
  previewText(editId: string, delta: string): void;
  endPreview(editId: string): void;
  setTitle(title: string): void;
  focusTitle(): void;
  follow(clientId: string | null): void;
  run(command: EditorCommand): boolean;
  can(command: EditorCommand): boolean;
  chooseSlash(command: EditorCommand): boolean;
  chooseMention(label: string, href: string): boolean;
  setLink(href: string | null): boolean;
  insertImage(src: string, alt: string): boolean;
  selectionRect(): Rect | null;
  blockElement(id: string): HTMLElement | null;
  scrollToBlock(id: string): void;
  focus(): void;
  selectBlocksIn(box: Box): void;
  destroy(): void;
}

export function editorPlugins(
  version: number,
  clientId: string,
  onThreadClick: (threadId: string) => void = () => undefined,
  onSendMention: (mentionId: string) => void = () => undefined,
): Plugin[] {
  return [
    slashPlugin,
    mentionPlugin,
    pendingMentionsPlugin(onSendMention),
    pastedMentionsPlugin,
    markdownInputRules(),
    ...editorKeymaps(),
    history(),
    collabPlugin(version, clientId),
    dropCursor({ color: "#767676", width: 2 }),
    authorTableEditing(),
    gapCursor(),
    blockIdsPlugin,
    arrivalPlugin,
    placeholderPlugin,
    presencePlugin(clientId),
    togglePlugin,
    drawnBlockEditing,
    tableCaretPlugin,
    blockSelectionPlugin,
    commentHighlightsPlugin(onThreadClick),
    previewPlugin,
    revealPlugin,
  ];
}

function markdownSlice(text: string): Slice {
  const doc = parseMarkdown(text).doc;
  return Slice.maxOpen(doc.content);
}

export function createEditor(
  place: HTMLElement,
  options: EditorOptions,
): EditorHandle {
  const doc = place.ownerDocument;
  const root = doc.createElement("div");
  root.className = "conotes-editor";
  const links = {
    watchFileUrl:
      options.watchFileUrl ??
      ((href: string, show: (url: string) => void) => {
        show(href);
        return () => undefined;
      }),
    openLink: (href: string) => options.onOpenLink?.(href),
    watchPageIcon: options.watchPageIcon ?? (() => () => undefined),
    remoteImages: options.remoteImages ?? noRemoteImages,
  };
  const editable = options.readOnly !== true;
  const title = createTitleField(
    doc,
    options.title,
    {
      onCommit: (value) => options.onTitleChange?.(value),
      onLeave: () => {
        view.dispatch(
          view.state.tr.setSelection(Selection.atStart(view.state.doc)),
        );
        view.focus();
      },
    },
    editable,
  );
  root.append(title.dom);
  place.append(root);
  const outbox = createOutbox(options.onSteps);
  const follower = pageFollower(root, (clientId) =>
    options.onFollowChange?.(clientId),
  );
  let headings: Heading[] = [];
  let followedHead: number | null = null;
  let confirmed = schema.nodeFromJSON(options.doc);
  let peers: readonly Peer[] = [];
  const threadClick = (threadId: string): void => {
    options.onThreadClick?.(threadId);
  };
  const sendMention = (mentionId: string): void => {
    options.onSendMention?.(mentionId);
  };

  const keepFollowing = (): void => {
    const followed = follower.followed;
    if (followed === null) return;
    if (!hasPeer(view.state, followed)) {
      follower.follow(null);
      return;
    }
    const head = peerHead(view.state, followed);
    if (head === null || head === followedHead) return;
    followedHead = head;
    follower.reveal(view.coordsAtPos(head));
  };

  const publish = (tr: Transaction | null): void => {
    if (tr === null || tr.docChanged) headings = headingsOf(view.state);
    options.onChange?.(snapshotOf(view.state, headings));
  };

  const view: EditorView = new EditorView(
    { mount: root.appendChild(doc.createElement("div")) },
    {
      state: EditorState.create({
        doc: confirmed,
        plugins: [
          ...editorPlugins(
            options.version,
            options.clientId,
            threadClick,
            sendMention,
          ),
          cardSlotPlugin,
        ],
      }),
      editable: () => editable,
      attributes: editable
        ? {
            class: "conotes-prose",
            spellcheck: "true",
            role: "textbox",
            "aria-multiline": "true",
            "aria-label": "Page content",
          }
        : {
            class: "conotes-prose",
            "aria-label": "Page content",
            tabindex: "0",
          },
      nodeViews: createNodeViews(links),
      markViews: createMarkViews(),
      clipboardSerializer,
      clipboardParser: domParser,
      domParser,
      clipboardTextParser: (text) => markdownSlice(text),
      handleKeyDown(current, event) {
        if (options.onKeyDown?.(event) === true) return true;
        const { selection } = current.state;
        const atStart =
          selection.empty &&
          selection.from === Selection.atStart(current.state.doc).from;
        if (event.key === "ArrowUp" && atStart) {
          title.focusEnd();
          return true;
        }
        return false;
      },
      handleClick(_current, _pos, event) {
        const target = event.target;
        if (!(target instanceof Element) || !(event.metaKey || event.ctrlKey))
          return false;
        const href = target.closest("a[href]")?.getAttribute("href");
        if (href == null) return false;
        links.openLink(href);
        return true;
      },
      dispatchTransaction(tr) {
        view.updateState(view.state.apply(tr));
        outbox.flush(view.state);
        publish(tr);
        keepFollowing();
      },
    },
  );
  publish(null);
  const agentEdits = createAgentEdits(view);

  const run = (command: EditorCommand): boolean =>
    editorCommands[command](
      view.state,
      (tr) => {
        view.dispatch(tr);
      },
      view,
    );

  return {
    receiveSteps(json, clientId, origin = {}) {
      const steps = stepsOf(json);
      confirmed = applySteps(confirmed, steps);
      view.dispatch(agentEdits.remote(view.state, steps, clientId, origin));
    },
    resendSteps() {
      outbox.resend(view.state);
    },
    version() {
      return getVersion(view.state);
    },
    hasPending() {
      return sendableSteps(view.state) !== null;
    },
    rebase(json, version) {
      const target = schema.nodeFromJSON(json);
      const local = sendableSteps(view.state)?.steps ?? [];
      const rebased = rebaseLocalSteps(confirmed, local, target);
      confirmed = target;
      const head = Math.min(view.state.selection.head, target.content.size);
      let state = EditorState.create({
        doc: target,
        selection: Selection.near(target.resolve(head)),
        plugins: [
          ...editorPlugins(version, options.clientId, threadClick, sendMention),
          cardSlotPlugin,
        ],
      });
      if (rebased.length > 0) {
        const tr = state.tr;
        for (const step of rebased) tr.step(step);
        state = state.apply(tr);
      }
      agentEdits.forget();
      view.updateState(state.apply(setPeers(state.tr, peers)));
      outbox.resend(view.state);
      publish(null);
    },
    setPeers(next) {
      const unconfirmed = sendableSteps(view.state)?.steps ?? [];
      peers = mapPeers(
        new Mapping(unconfirmed.map((step) => step.getMap())),
        next,
      );
      view.dispatch(setPeers(view.state.tr, peers));
    },
    setThreads(ranges) {
      view.dispatch(setHighlights(view.state, ranges));
    },
    setThread(id, range) {
      view.dispatch(setHighlight(view.state, id, range));
    },
    setActiveThread(threadId) {
      view.dispatch(setActiveHighlight(view.state, threadId));
    },
    selectionAnchor() {
      return selectionAnchor(view.state);
    },
    startComment() {
      const anchor = selectionAnchor(view.state);
      if (anchor === null) return null;
      const { from, to } = view.state.selection;
      view.dispatch(setDraftHighlight(view.state, { from, to }));
      return anchor;
    },
    endComment() {
      view.dispatch(setDraftHighlight(view.state, null));
    },
    threadRect(threadId) {
      return highlightRect(view, threadId);
    },
    showCardIn(slot) {
      if (!view.isDestroyed) view.dispatch(setCardSlot(view.state, slot));
    },
    startPreview(preview) {
      agentEdits.start(preview);
    },
    previewText(editId, delta) {
      agentEdits.write(editId, delta);
    },
    endPreview(editId) {
      agentEdits.end(editId);
    },
    setTitle(value) {
      title.set(value);
    },
    focusTitle() {
      title.selectAll();
    },
    follow(clientId) {
      followedHead = null;
      follower.follow(clientId);
      keepFollowing();
    },
    run(command) {
      const done = run(command);
      view.focus();
      return done;
    },
    can(command) {
      return editorCommands[command](view.state);
    },
    chooseSlash(command) {
      const trigger = slashTrigger(view.state);
      if (trigger !== null) {
        view.dispatch(
          closeSlash(view.state.tr.delete(trigger.from, trigger.to)),
        );
      }
      const done = run(command);
      view.focus();
      return done;
    },
    chooseMention(label, href) {
      const trigger = mentionTrigger(view.state);
      const link = view.state.schema.marks.link;
      if (trigger === null || link === undefined) return false;
      const { tr } = view.state;
      tr.replaceWith(trigger.from, trigger.to, [
        view.state.schema.text(`@${label}`, [link.create({ href })]),
        view.state.schema.text(" "),
      ]);
      view.dispatch(waitToSend(closeMention(tr), href));
      view.focus();
      return true;
    },
    setLink(href) {
      return setLink(href)(view.state, (tr) => {
        view.dispatch(tr);
      });
    },
    insertImage(src, alt) {
      const image = schema.nodes.image.create({ src, alt });
      view.dispatch(view.state.tr.replaceSelectionWith(image).scrollIntoView());
      return true;
    },
    selectionRect() {
      return selectionRect(view);
    },
    blockElement(id) {
      const block = view.dom.querySelector(`[data-block-id="${id}"]`);
      return block instanceof HTMLElement ? block : null;
    },
    scrollToBlock(id) {
      const block = view.dom.querySelector(`[data-block-id="${id}"]`);
      const reduced =
        doc.defaultView?.matchMedia("(prefers-reduced-motion: reduce)")
          .matches ?? true;
      block?.scrollIntoView({
        block: "start",
        behavior: reduced ? "auto" : "smooth",
      });
    },
    selectBlocksIn(box) {
      const selection = blocksInBox(view, box);
      if (selection === null) return;
      if (!selection.eq(view.state.selection)) {
        view.dispatch(view.state.tr.setSelection(selection));
      }
      view.focus();
    },
    focus() {
      view.focus();
    },
    destroy() {
      agentEdits.forget();
      follower.destroy();
      view.destroy();
      root.remove();
    },
  };
}
