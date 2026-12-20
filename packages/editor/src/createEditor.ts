import type { EditorHandle } from "./editorHandle";
export type { EditorHandle } from "./editorHandle";
import { languageWord, type Renderers } from "./renderers/renderers";
import { parseMarkdown, schema, writeMarkdown } from "@conotes/core";
import { dropCursor } from "prosemirror-dropcursor";
import { gapCursor } from "prosemirror-gapcursor";
import { history, closeHistory } from "prosemirror-history";
import { Slice } from "prosemirror-model";
import { EditorState, Selection } from "prosemirror-state";
import type { Plugin, Transaction } from "prosemirror-state";
import { Mapping } from "prosemirror-transform";
import { EditorView } from "prosemirror-view";
import { getVersion, sendableSteps } from "prosemirror-collab";
import { createAgentEdits } from "./agentEdits";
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
  type EditorCommand,
  type EditorSnapshot,
  type Heading,
} from "./commands/editorCommands";
import { setLink } from "./commands/marks";
import { chooseWiki } from "./input/wikiInput";
import { inlineMatchesPlugin } from "./inline/inlineMatches";
import { markdownInputRules } from "./input/inputRules";
import { editorKeymaps } from "./input/keymap";
import {
  createMarkViews,
  createNodeViews,
  type FileLinks,
} from "./nodes/nodeViews";
import { noRemoteImages } from "./nodes/image/remoteImage";
import { drawnBlockEditing } from "./nodes/codeBlock/drawnBlockView";
import { cardSlotPlugin, setCardSlot } from "./plugins/cardSlot";
import { authorTableEditing } from "./nodes/table/tableEditing";
import { tableCaretPlugin } from "./nodes/table/tableView";
import { blockSelectionPlugin, blocksInBox } from "./plugins/blockSelection";
import { togglePlugin } from "./nodes/toggle/toggle";
import { arrivalPlugin } from "./plugins/arrival";
import {
  heldPlacesPlugin,
  holdPlace,
  insertedSlice,
  keepPlaces,
} from "./plugins/heldPlaces";
import { incomingFilesPlugin } from "./plugins/incomingFiles";
import { lineBelowPlugin, writeBelow } from "./plugins/lineBelow";
import { linkClicksPlugin } from "./plugins/linkClicks";
import { blockIdsPlugin } from "./plugins/blockIds";
import {
  commentHighlightsPlugin,
  setActiveHighlight,
  setDraftHighlight,
  setHighlight,
  setHighlights,
} from "./plugins/commentHighlights";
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
import { pastedMentionsPlugin } from "./plugins/pastedMentions";
import { pendingMentionsPlugin, waitToSend } from "./plugins/pendingMentions";
import {
  closeMention,
  closeSlash,
  mentionPlugin,
  mentionTrigger,
  slashPlugin,
  slashTrigger,
  wikiPlugins,
} from "./plugins/textTriggers";
import { clipboardSerializer } from "./schema/domSpecs";
import { domParser } from "./schema/domParser";
import { createTitleField } from "./title/titleField";

export interface EditorOptions extends Partial<Omit<FileLinks, "openLink">> {
  renderers?: Renderers;
  onEdit?: () => void;
  onSelection?: () => void;
  doc: unknown;
  version: number;
  clientId: string;
  title: string;
  titleFixed?: boolean;
  onSteps: (batch: StepBatch) => void;
  onChange?: (snapshot: EditorSnapshot) => void;
  onTitleChange?: (title: string) => void;
  onOpenLink?: (href: string) => void;
  onFiles?: (files: readonly File[]) => boolean;
  onFollowChange?: (clientId: string | null) => void;
  onKeyDown?: (event: KeyboardEvent) => boolean;
  onThreadClick?: (threadId: string) => void;
  onSendMention?: (mentionId: string, text: string) => void;
  readOnly?: boolean;
}

export function editorPlugins(
  version: number,
  clientId: string,
  onThreadClick: (threadId: string) => void = () => undefined,
  onSendMention: (mentionId: string, text: string) => void = () => undefined,
  renderers?: Renderers,
): Plugin[] {
  return [
    ...wikiPlugins,
    slashPlugin,
    mentionPlugin,
    pendingMentionsPlugin(onSendMention),
    pastedMentionsPlugin,
    markdownInputRules(),
    ...editorKeymaps(),
    history(),
    collabPlugin(version, clientId),
    dropCursor({ color: "var(--edge)", width: 2 }),
    authorTableEditing(),
    gapCursor(),
    blockIdsPlugin,
    arrivalPlugin,
    placeholderPlugin,
    presencePlugin(clientId),
    togglePlugin,
    drawnBlockEditing(renderers?.find),
    tableCaretPlugin,
    lineBelowPlugin,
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
    mountApp: options.mountApp,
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
    editable && options.titleFixed !== true,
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
  const sendMention = (mentionId: string, text: string): void => {
    options.onSendMention?.(mentionId, text);
  };

  const pluginsAt = (version: number): Plugin[] => [
    ...editorPlugins(
      version,
      options.clientId,
      threadClick,
      sendMention,
      options.renderers,
    ),
    cardSlotPlugin,
    heldPlacesPlugin,
    linkClicksPlugin(links.openLink),
    incomingFilesPlugin((files) => options.onFiles?.(files) === true),
    ...(options.renderers === undefined
      ? []
      : [inlineMatchesPlugin(options.renderers.inline, links)]),
  ];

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
        plugins: pluginsAt(options.version),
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
      nodeViews: createNodeViews(links, options.renderers?.find),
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
      dispatchTransaction(tr) {
        const previous = view.state.selection;
        view.updateState(view.state.apply(tr));
        outbox.flush(view.state);
        publish(tr);
        if (tr.docChanged) options.onEdit?.();
        if (!view.state.selection.eq(previous)) options.onSelection?.();
        keepFollowing();
      },
    },
  );
  const stop = options.renderers?.subscribe((languages) => {
    const used = new Set<string>();
    view.state.doc.descendants((node) => {
      if (node.type.name === "code_block")
        used.add(languageWord(String(node.attrs.language ?? "")));
    });
    if (!languages.some((language) => used.has(language))) return;
    view.setProps({
      nodeViews: createNodeViews(links, options.renderers?.find),
    });
  });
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
        plugins: pluginsAt(version),
      });
      if (rebased.length > 0) {
        const tr = state.tr;
        for (const step of rebased) tr.step(step);
        state = state.apply(tr);
      }
      agentEdits.forget();
      view.updateState(
        state.apply(keepPlaces(view.state, setPeers(state.tr, peers))),
      );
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
    markdown: () => writeMarkdown(null, view.state.doc),
    selectedText() {
      const { doc, selection } = view.state;
      return doc.textBetween(selection.from, selection.to, "\n");
    },
    insertMarkdown(text) {
      if (!editable) return false;
      const slice = insertedSlice(text);
      view.dispatch(closeHistory(view.state.tr.replaceSelection(slice)));
      view.dispatch(closeHistory(view.state.tr));
      view.focus();
      return true;
    },
    chooseSlash(command) {
      const trigger = slashTrigger(view.state);
      if (trigger !== null) {
        view.dispatch(
          closeSlash(view.state.tr.delete(trigger.from, trigger.to)),
        );
      }
      const done = command === undefined || run(command);
      view.focus();
      return done;
    },
    chooseWiki: (target) => chooseWiki(view, target),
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
    holdPlace: (label) => (editable ? holdPlace(view, label) : null),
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
    writeBelow: (y) => writeBelow(view, y),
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
      stop?.();
      agentEdits.forget();
      follower.destroy();
      view.destroy();
      root.remove();
    },
  };
}
