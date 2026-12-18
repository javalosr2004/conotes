import { Window } from "happy-dom";
import { schema } from "@conotes/core";
import type { Node } from "prosemirror-model";
import { EditorState, TextSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { editorPlugins } from "../createEditor";
import { noRemoteImages } from "../nodes/image/remoteImage";
import { createMarkViews, createNodeViews } from "../nodes/nodeViews";

const browser = new Window({ url: "http://localhost/" });

Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  HTMLElement: browser.HTMLElement,
  HTMLInputElement: browser.HTMLInputElement,
  HTMLDetailsElement: browser.HTMLDetailsElement,
  Element: browser.Element,
  Node: browser.Node,
  KeyboardEvent: browser.KeyboardEvent,
  MouseEvent: browser.MouseEvent,
  ClipboardEvent: browser.ClipboardEvent,
  MutationObserver: browser.MutationObserver,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: (callback: () => void) => setTimeout(callback, 0),
  cancelAnimationFrame: (id: number) => {
    clearTimeout(id);
  },
});

export { browser };

export function mountView(
  doc: Node,
  cursor?: number,
  onSendMention?: (mentionId: string) => void,
): EditorView {
  const state = EditorState.create({
    doc,
    plugins: editorPlugins(0, "me", undefined, onSendMention),
  });
  const place = document.createElement("div");
  document.body.append(place);
  const view = new EditorView(place, {
    state,
    nodeViews: createNodeViews({
      watchFileUrl: (href, show) => {
        show(href);
        return () => undefined;
      },
      openLink: () => undefined,
      watchPageIcon: () => () => undefined,
      remoteImages: noRemoteImages,
    }),
    markViews: createMarkViews(),
  });
  if (cursor !== undefined) {
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, cursor)),
    );
  }
  return view;
}

export function typeText(view: EditorView, text: string): void {
  for (const char of text) {
    const { from, to } = view.state.selection;
    const handled = view.someProp("handleTextInput", (handle) =>
      handle(view, from, to, char, () =>
        view.state.tr.insertText(char, from, to),
      ),
    );
    if (handled !== true)
      view.dispatch(view.state.tr.insertText(char, from, to));
  }
}

export function pressKey(
  view: EditorView,
  key: string,
  shiftKey = false,
  modifiers: { altKey?: boolean; metaKey?: boolean; ctrlKey?: boolean } = {},
): boolean {
  const event = new KeyboardEvent("keydown", { key, shiftKey, ...modifiers });
  return (
    view.someProp("handleKeyDown", (handle) => handle(view, event)) === true
  );
}

export const n = schema.nodes;

export function paragraph(text = ""): Node {
  return n.paragraph.create(null, text === "" ? null : schema.text(text));
}

export function docOf(...blocks: Node[]): Node {
  return n.doc.create(null, blocks);
}
