import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import type { EditorHandle } from "@conotes/editor";

interface Drag {
  x: number;
  y: number;
  toX: number;
  toY: number;
}

const startMovement = 4;
const emptySpace = ".page-pane, .page, .page-editor-host, .page-editor";

function boxOf(drag: Drag): {
  left: number;
  top: number;
  right: number;
  bottom: number;
} {
  return {
    left: Math.min(drag.x, drag.toX),
    top: Math.min(drag.y, drag.toY),
    right: Math.max(drag.x, drag.toX),
    bottom: Math.max(drag.y, drag.toY),
  };
}

export function BlockBox({
  pane,
  editor,
}: {
  pane: HTMLElement;
  editor: EditorHandle;
}): ReactElement | null {
  const [drag, setDrag] = useState<Drag | null>(null);

  useEffect(() => {
    let current: Drag | null = null;
    let dragged = false;
    const move = (event: PointerEvent): void => {
      if (current === null) return;
      current = { ...current, toX: event.clientX, toY: event.clientY };
      const box = boxOf(current);
      if (
        box.right - box.left < startMovement &&
        box.bottom - box.top < startMovement
      ) {
        return;
      }
      dragged = true;
      setDrag(current);
      editor.selectBlocksIn(box);
    };
    const end = (): void => {
      current = null;
      setDrag(null);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    const start = (event: PointerEvent): void => {
      dragged = false;
      if (event.button !== 0 || event.pointerType !== "mouse") return;
      if (!(event.target instanceof Element)) return;
      if (!event.target.matches(emptySpace)) return;
      event.preventDefault();
      current = {
        x: event.clientX,
        y: event.clientY,
        toX: event.clientX,
        toY: event.clientY,
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", end);
      window.addEventListener("pointercancel", end);
    };
    const click = (event: MouseEvent): void => {
      if (dragged || !(event.target instanceof Element)) return;
      if (!event.target.matches(emptySpace)) return;
      if (editor.writeBelow(event.clientY)) return;
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && pane.contains(focused)) {
        focused.blur();
      }
    };
    pane.addEventListener("pointerdown", start);
    pane.addEventListener("click", click);
    return () => {
      pane.removeEventListener("pointerdown", start);
      pane.removeEventListener("click", click);
      end();
    };
  }, [pane, editor]);

  if (drag === null) return null;
  const box = boxOf(drag);
  return (
    <div
      className="block-box"
      aria-hidden="true"
      style={{
        left: box.left,
        top: box.top,
        width: box.right - box.left,
        height: box.bottom - box.top,
      }}
    />
  );
}
