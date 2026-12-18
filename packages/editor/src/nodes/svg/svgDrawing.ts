import type { Renderer } from "../../renderers/drawing";
import { createNativeSvg } from "./nativeSvg";
import { repairPartialSvg } from "./partialSvg";

export const svgRenderer: Renderer = {
  language: "svg",
  name: "Drawing",
  create(doc) {
    const drawing = createNativeSvg(doc);
    return {
      element: drawing.element,
      show(source, animate) {
        const whole = repairPartialSvg(source);
        if (whole !== null && drawing.show(whole, animate)) return null;
        return "This drawing has no <svg> element yet.";
      },
      destroy: () => undefined,
    };
  },
};
