import {
  autoUpdate,
  flip,
  offset,
  shift,
  useFloating,
} from "@floating-ui/react-dom";
import type { Placement } from "@floating-ui/react-dom";
import { useEffect, useMemo } from "react";
import type { CSSProperties } from "react";

export function useEditorFloating(
  rect: (() => DOMRect | null) | null,
  context: HTMLElement | null,
  placement: Placement,
  revision: unknown,
): {
  setFloating: (element: HTMLElement | null) => void;
  style: CSSProperties;
} {
  const reference = useMemo(
    () =>
      rect === null
        ? null
        : {
            getBoundingClientRect: () => rect() ?? new DOMRect(),
            contextElement: context ?? undefined,
          },
    [rect, context],
  );
  const { refs, floatingStyles, update } = useFloating({
    placement,
    strategy: "fixed",
    transform: false,
    elements: { reference },
    whileElementsMounted: autoUpdate,
    middleware: [offset(8), flip({ padding: 8 }), shift({ padding: 8 })],
  });
  useEffect(() => {
    update();
  }, [update, revision]);
  return { setFloating: refs.setFloating, style: floatingStyles };
}
