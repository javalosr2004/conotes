import { TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";

export interface Rect {
  x: number;
  y: number;
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

function rectOf(
  left: number,
  top: number,
  right: number,
  bottom: number,
): Rect {
  return {
    x: left,
    y: top,
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
  };
}

function unionOf(rects: readonly DOMRect[]): Rect | null {
  const shown = rects.filter((rect) => rect.width > 0 || rect.height > 0);
  if (shown.length === 0) return null;
  return rectOf(
    Math.min(...shown.map((rect) => rect.left)),
    Math.min(...shown.map((rect) => rect.top)),
    Math.max(...shown.map((rect) => rect.right)),
    Math.max(...shown.map((rect) => rect.bottom)),
  );
}

function visiblePart(view: EditorView, rect: Rect): Rect {
  const height = view.dom.ownerDocument.defaultView?.innerHeight ?? rect.bottom;
  const top = Math.max(rect.top, 0);
  const bottom = Math.min(rect.bottom, height);
  return bottom > top ? rectOf(rect.left, top, rect.right, bottom) : rect;
}

function blocksRect(view: EditorView, from: number, to: number): Rect | null {
  const rects: DOMRect[] = [];
  view.state.doc.nodesBetween(from, to, (node, pos) => {
    if (pos < from || pos + node.nodeSize > to) return true;
    const dom = view.nodeDOM(pos);
    if (dom instanceof Element) rects.push(dom.getBoundingClientRect());
    return false;
  });
  return unionOf(rects);
}

export function selectionRect(view: EditorView): Rect | null {
  const { selection } = view.state;
  const { from, to } = selection;
  if (!(selection instanceof TextSelection)) {
    const blocks = blocksRect(view, from, to);
    if (blocks !== null) return visiblePart(view, blocks);
  }
  try {
    const start = view.coordsAtPos(from);
    const end = view.coordsAtPos(to, -1);
    return rectOf(
      Math.min(start.left, end.left),
      Math.min(start.top, end.top),
      Math.max(start.right, end.right),
      Math.max(start.bottom, end.bottom),
    );
  } catch {
    return null;
  }
}

export function highlightRect(view: EditorView, threadId: string): Rect | null {
  const marks = view.dom.querySelectorAll(
    `[data-thread-id="${CSS.escape(threadId)}"]`,
  );
  return unionOf([...marks].map((mark) => mark.getBoundingClientRect()));
}
