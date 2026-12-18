import type { Renderer } from "../../renderers/drawing";
import { latestOnly, problemFrom } from "../../renderers/latestOnly";

export const mathRenderer: Renderer = {
  languages: ["math", "latex"],
  create(doc) {
    const element = doc.createElement("div");
    element.className = "math-canvas";
    return {
      element,
      show: latestOnly(async (source) => {
        const { default: katex } = await import("./mathLibrary");
        const next = doc.createElement("div");
        try {
          katex.render(source, next, {
            displayMode: true,
            strict: "ignore",
            trust: false,
          });
        } catch (error) {
          return problemFrom(error).replace(/^KaTeX parse error: /, "");
        }
        element.replaceChildren(...next.childNodes);
        return null;
      }),
      destroy: () => undefined,
    };
  },
};
