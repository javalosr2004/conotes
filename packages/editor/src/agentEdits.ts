import { sendableSteps } from "prosemirror-collab";
import type { EditorState, Transaction } from "prosemirror-state";
import type { Step } from "prosemirror-transform";
import type { EditorView } from "prosemirror-view";
import { remoteTransaction } from "./collab/collabClient";
import { createMarkdownView } from "./markdownView/markdownView";
import type { MarkdownView } from "./markdownView/markdownView";
import { markRemote } from "./plugins/arrival";
import { peerColor } from "./plugins/presence";
import { fromConfirmed } from "./plugins/confirmedPositions";
import {
  drawnEditAt,
  drawnMarkdown,
  drawnSource,
  followingEdit,
} from "./plugins/drawnEdit";
import type { DrawnEdit } from "./plugins/drawnEdit";
import {
  addPreview,
  hasPreview,
  previewOver,
  removePreview,
} from "./plugins/preview";
import { addReveal, insertedRanges } from "./plugins/reveal";

export interface PreviewStart {
  editId: string;
  from: number;
  to: number;
  label: string;
  color: string;
}

export interface StepOrigin {
  turnId?: string;
  editId?: string;
}

interface OpenPreview {
  view: MarkdownView;
  text: string;
  drawn: DrawnEdit | null;
}

export interface AgentEdits {
  start(preview: PreviewStart): void;
  write(editId: string, delta: string): void;
  end(editId: string): void;
  remote(
    state: EditorState,
    steps: readonly Step[],
    clientId: string,
    origin: StepOrigin,
  ): Transaction;
  forget(): void;
}

const agentColor = "var(--agent)";

function previewElement(
  doc: Document,
  preview: PreviewStart,
  body: HTMLElement,
): HTMLElement {
  const element = doc.createElement("div");
  element.className = "agent-preview";
  element.contentEditable = "false";
  element.dataset.editId = preview.editId;
  element.style.setProperty("--caret-color", preview.color);
  element.setAttribute("role", "group");
  element.setAttribute("aria-label", preview.label);
  element.title = preview.label;
  element.append(body);
  return element;
}

export function createAgentEdits(view: EditorView): AgentEdits {
  const doc = view.dom.ownerDocument;
  const open = new Map<string, OpenPreview>();
  const reduced = (): boolean =>
    doc.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches ??
    true;

  const close = (editId: string): void => {
    open.get(editId)?.view.destroy();
    open.delete(editId);
  };

  const drawnAt = (from: number, to: number): DrawnEdit | null => {
    const drawn = drawnEditAt(view.state.doc, from, to);
    if (drawn === null) return null;
    const earlierId = previewOver(view.state, drawn.from, drawn.to);
    const earlier = earlierId === null ? undefined : open.get(earlierId);
    if (earlierId === null || earlier === undefined) return drawn;
    close(earlierId);
    view.dispatch(removePreview(view.state.tr, earlierId));
    return earlier.drawn === null
      ? drawn
      : followingEdit(drawn, drawnSource(earlier.drawn, earlier.text));
  };

  return {
    start(preview) {
      close(preview.editId);
      const from = fromConfirmed(view.state, preview.from, 1);
      const to = Math.max(from, fromConfirmed(view.state, preview.to, -1));
      const drawn = drawnAt(from, to);
      const markdown = createMarkdownView(doc, {
        className: "agent-preview-body",
        openLink: () => undefined,
        workspaceFileUrl: () => null,
      });
      open.set(preview.editId, { view: markdown, text: "", drawn });
      if (drawn !== null) markdown.show(drawnMarkdown(drawn, ""), false);
      const element = previewElement(doc, preview, markdown.element);
      view.dispatch(
        addPreview(view.state, {
          editId: preview.editId,
          from: drawn?.from ?? from,
          to: drawn?.to ?? to,
          element,
        }),
      );
    },
    write(editId, delta) {
      const preview = open.get(editId);
      if (preview === undefined) return;
      preview.text += delta;
      const { drawn, text } = preview;
      preview.view.show(
        drawn === null ? text : drawnMarkdown(drawn, text),
        true,
      );
    },
    end(editId) {
      if (!open.has(editId)) return;
      close(editId);
      view.dispatch(removePreview(view.state.tr, editId));
    },
    remote(state, steps, clientId, origin) {
      const local = sendableSteps(state)?.steps.length ?? 0;
      const tr = remoteTransaction(state, steps, clientId);
      const editId = origin.editId;
      if (editId !== undefined && hasPreview(state, editId)) {
        close(editId);
        return removePreview(tr, editId);
      }
      if (origin.turnId === undefined || reduced()) return markRemote(tr);
      const ranges = insertedRanges(tr, local, steps.length);
      const color = peerColor(state, clientId) ?? agentColor;
      return addReveal(tr, ranges, color);
    },
    forget() {
      for (const editId of [...open.keys()]) close(editId);
    },
  };
}
