import { useEffect, useState } from "react";
import type { Heading } from "@conotes/editor";
import { usePageEditor, usePageState } from "../page/PageEditorContext";

const readingLine = 96;
const noHeadings: readonly Heading[] = [];

export function useOutline(): readonly Heading[] {
  return usePageState((state) => state.snapshot?.headings ?? noHeadings);
}

export function useActiveHeading(headings: readonly Heading[]): number {
  const { editor, pane } = usePageEditor();
  const [active, setActive] = useState(-1);

  useEffect(() => {
    if (pane === null) return;
    let frame = 0;
    const measure = (): void => {
      frame = 0;
      const line = pane.getBoundingClientRect().top + readingLine;
      let current = headings.length > 0 ? 0 : -1;
      headings.forEach((heading, index) => {
        const top = editor
          .blockElement(heading.id)
          ?.getBoundingClientRect().top;
        if (top !== undefined && top <= line) current = index;
      });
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
  }, [editor, pane, headings]);

  return active;
}
