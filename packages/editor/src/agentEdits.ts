import { sendableSteps } from "prosemirror-collab";
import type { EditorState, Transaction } from "prosemirror-state";
import type { Step } from "prosemirror-transform";
import type { EditorView } from "prosemirror-view";
import { remoteTransaction } from "./collab/collabClient";
import { createMarkdownView } from "./markdownView/markdownView";
import type { MarkdownView } from "./markdownView/markdownView";
import { markRemote } from "./plugins/arrival";
import { peerColor } from "./plugins/presence";
import { addPreview, hasPreview, removePreview } from "./plugins/preview";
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

const agentColor = "#f97316";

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
  const label = doc.createElement("div");
  label.className = "agent-preview-label";
  const text = doc.createElement("span");
  text.textContent = preview.label;
  label.append(text);
  element.append(label, body);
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

  return {
    start(preview) {
      close(preview.editId);
      const markdown = createMarkdownView(doc, {
        className: "agent-preview-body",
        openLink: () => undefined,
      });
      open.set(preview.editId, { view: markdown, text: "" });
      const element = previewElement(doc, preview, markdown.element);
      view.dispatch(
        addPreview(view.state, {
          editId: preview.editId,
          from: preview.from,
          to: preview.to,
          element,
        }),
      );
    },
    write(editId, delta) {
      const preview = open.get(editId);
      if (preview === undefined) return;
      preview.text += delta;
      preview.view.show(preview.text, true);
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
