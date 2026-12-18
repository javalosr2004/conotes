import { z } from "zod";
import { shownInline } from "@conotes/core";
import type { Node } from "prosemirror-model";
import type { EditorView, NodeView } from "prosemirror-view";
import { fileName, stringAttr } from "../../schema/attrs";
import type { FileLinks } from "../nodeViews";
import { embeddedUrl } from "./embeddedUrl";

export function artifactSandbox(href: string): string {
  return /\.html?(?:[?#]|$)/i.test(href) ? "allow-scripts" : "";
}

function button(doc: Document, label: string, run: () => void): HTMLElement {
  const element = doc.createElement("button");
  element.type = "button";
  element.textContent = label;
  element.addEventListener("click", run);
  return element;
}

const frameHeight = { min: 80, max: 1600 };

const heightSchema = z.strictObject({ conotesHeight: z.number() });
function heightOf(data: unknown): number | null {
  const parsed = heightSchema.safeParse(data);
  if (!parsed.success) return null;
  const height = parsed.data.conotesHeight;
  return Math.min(frameHeight.max, Math.max(frameHeight.min, height));
}

function inlineFrame(
  doc: Document,
  href: string,
  title: string,
  links: FileLinks,
): { frame: HTMLIFrameElement; stop: () => void } {
  const frame = doc.createElement("iframe");
  frame.className = "artifact-frame";
  frame.title = title;
  frame.loading = "lazy";
  frame.setAttribute("sandbox", artifactSandbox(href));
  frame.setAttribute("referrerpolicy", "no-referrer");
  let unmount: (() => void) | undefined;
  const stopWatching = links.watchFileUrl(href, (url) => {
    unmount?.();
    if (links.mountApp) unmount = links.mountApp(frame, embeddedUrl(url));
    else frame.src = embeddedUrl(url);
  });
  const onMessage = (event: MessageEvent): void => {
    if (event.source !== frame.contentWindow) return;
    const height = heightOf(event.data);
    if (height !== null) frame.style.height = `${String(height)}px`;
  };
  const window = doc.defaultView;
  window?.addEventListener("message", onMessage);
  return {
    frame,
    stop: () => {
      unmount?.();
      stopWatching();
      window?.removeEventListener("message", onMessage);
    },
  };
}

export function artifactNodeView(
  node: Node,
  view: EditorView,
  getPos: () => number | undefined,
  links: FileLinks,
): NodeView {
  const doc = view.dom.ownerDocument;
  const href = stringAttr(node.attrs, "href");
  const name = fileName(href);
  const title = stringAttr(node.attrs, "title") || name;
  const inline = node.attrs.inline === true;
  const figure = doc.createElement("figure");
  figure.className = inline ? "artifact" : "artifact is-card";
  const header = doc.createElement("figcaption");
  const label = doc.createElement("span");
  label.className = "artifact-title";
  label.textContent = title;
  header.append(label);
  if (!inline && title !== name) {
    const file = doc.createElement("span");
    file.className = "artifact-file";
    file.textContent = name;
    header.append(file);
  }
  const actions: HTMLElement[] = [];
  if (view.editable) {
    actions.push(
      button(doc, inline ? "Show as link" : "Show inline", () => {
        const pos = getPos();
        if (pos === undefined) return;
        const shown = inline
          ? node.type.create({ ...node.attrs, inline: false })
          : shownInline(node);
        view.dispatch(
          view.state.tr.replaceWith(pos, pos + node.nodeSize, shown),
        );
      }),
    );
  }
  actions.push(
    button(doc, "Open", () => {
      links.openLink(href);
    }),
  );
  header.append(...actions);
  figure.append(header);
  const embedded = inline ? inlineFrame(doc, href, title, links) : null;
  if (embedded !== null) figure.append(embedded.frame);
  return {
    dom: figure,
    destroy: () => embedded?.stop(),
    stopEvent: (event) =>
      event.target instanceof Element &&
      event.target.closest("button") !== null,
    ignoreMutation: () => true,
  };
}
