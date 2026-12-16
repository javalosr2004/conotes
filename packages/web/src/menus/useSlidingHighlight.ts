import { useLayoutEffect, useState } from "react";
import type { CSSProperties, RefObject } from "react";

interface HighlightBox {
  top: number;
  height: number;
  moved: boolean;
}

export function useSlidingHighlight(
  list: RefObject<HTMLElement | null>,
  active: number,
  itemSelector: string,
): CSSProperties {
  const [box, setBox] = useState<HighlightBox | null>(null);

  useLayoutEffect(() => {
    const item = list.current?.querySelectorAll(itemSelector)[active];
    if (!(item instanceof HTMLElement)) {
      setBox(null);
      return;
    }
    const top = item.offsetTop;
    const height = item.offsetHeight;
    setBox((current) => ({ top, height, moved: current !== null }));
  }, [list, active, itemSelector]);

  if (box === null) return { opacity: 0, transition: "none" };
  return {
    transform: `translateY(${box.top}px)`,
    height: box.height,
    transitionProperty: box.moved ? "transform, height" : "none",
  };
}
