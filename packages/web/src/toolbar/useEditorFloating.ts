import {
  autoUpdate,
  flip,
  offset,
  shift,
  size,
  useFloating,
} from "@floating-ui/react-dom";
import type { Placement } from "@floating-ui/react-dom";
import type { Rect } from "@conotes/editor";
import { useEffect, useMemo } from "react";
import type { CSSProperties } from "react";

export interface FloatingOptions {
  rect: (() => Rect | null) | null;
  placement: Placement;
  fallback: Placement;
  boundary: Element | null;
  avoid: HTMLElement | null;
  limitHeight: number | null;
  revision: unknown;
}

const edge = 8;

export function useEditorFloating(options: FloatingOptions): {
  setFloating: (element: HTMLElement | null) => void;
  style: CSSProperties;
} {
  const { rect, revision } = options;
  const scroller = options.boundary;
  const reference = useMemo(
    () =>
      rect === null
        ? null
        : {
            getBoundingClientRect: () => rect() ?? new DOMRect(),
            ...(scroller === null ? {} : { contextElement: scroller }),
          },
    [rect, scroller],
  );
  const avoidTop = options.avoid?.getBoundingClientRect().top;
  const padding = {
    top: edge,
    left: edge,
    right: edge,
    bottom:
      avoidTop === undefined ? edge : window.innerHeight - avoidTop + edge,
  };
  const limitHeight = options.limitHeight;
  const { refs, floatingStyles, update } = useFloating({
    placement: options.placement,
    strategy: "fixed",
    transform: false,
    elements: { reference },
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(edge),
      flip({
        padding,
        fallbackPlacements: [options.fallback],
        ...(options.boundary === null ? {} : { boundary: options.boundary }),
      }),
      shift({ padding }),
      limitHeight === null
        ? null
        : size({
            padding,
            apply: ({ availableHeight, elements }) => {
              elements.floating.style.maxHeight = `${Math.max(120, Math.min(limitHeight, availableHeight))}px`;
            },
          }),
    ],
  });
  useEffect(() => {
    update();
  }, [update, revision]);
  return { setFloating: refs.setFloating, style: floatingStyles };
}
