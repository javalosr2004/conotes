import { useEffect, useState } from "react";
import { usePageEditor } from "../page/PageEditorContext";
import type { OutlineHeading } from "../page/editorBoundary";
import { useStore } from "../state/store";

const readingLine = 96;

export function useOutline(): readonly OutlineHeading[] {
  return useStore(usePageEditor().view, (view) => view.outline);
}

export function useActiveHeading(count: number): number {
  const { editor, pane } = usePageEditor();
  const [active, setActive] = useState(-1);

  useEffect(() => {
    if (pane === null || editor === null) return;
    let frame = 0;
    const measure = (): void => {
      frame = 0;
      const line = pane.getBoundingClientRect().top + readingLine;
      let current = count > 0 ? 0 : -1;
      for (let index = 0; index < count; index += 1) {
        const top = editor.headingElement(index)?.getBoundingClientRect().top;
        if (top !== undefined && top <= line) current = index;
      }
      setActive(current);
    };
    const schedule = (): void => {
      if (frame === 0) frame = requestAnimationFrame(measure);
    };
    schedule();
    pane.addEventListener("scroll", schedule, { passive: true });
    return () => {
      pane.removeEventListener("scroll", schedule);
      cancelAnimationFrame(frame);
    };
  }, [editor, pane, count]);

  return active;
}

export function useRevealHeading(): (index: number) => void {
  const { editor } = usePageEditor();
  return (index) => {
    const heading = editor?.headingElement(index);
    if (heading === null || heading === undefined) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    heading.scrollIntoView({
      block: "start",
      behavior: still ? "auto" : "smooth",
    });
  };
}
