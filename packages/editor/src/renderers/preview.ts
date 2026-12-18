import { problemFrom } from "./latestOnly";
import type { Drawing, Problem, Renderer } from "./drawing";
import type { Replace } from "./replaceText";

export interface Preview {
  readonly element: HTMLElement;
  show(
    source: string,
    options: {
      animate: boolean;
      streaming: boolean;
      replace?: Replace | null;
    },
  ): void;
  destroy(): void;
}

export function createPreview(doc: Document, renderer: Renderer): Preview {
  const element = doc.createElement("div");
  element.className = "drawing";
  let drawing: Drawing;
  try {
    drawing = renderer.create(doc);
  } catch (error) {
    drawing = {
      element: doc.createElement("div"),
      show() {
        throw error;
      },
      destroy: () => undefined,
    };
  }
  const note = doc.createElement("p");
  note.className = "drawing-note";
  note.hidden = true;
  const undrawn = doc.createElement("pre");
  undrawn.className = "undrawn-source";
  element.append(drawing.element, note);
  let newest = 0;
  let drew = false;
  let redraw: (() => void) | undefined;
  const refresh = (): void => redraw?.();
  doc.addEventListener("conotes-theme", refresh);
  const preview: Preview = {
    element,
    show(source, { animate, streaming, replace = null }) {
      redraw = () => {
        preview.show(source, { animate: false, streaming, replace });
      };
      newest += 1;
      const turn = newest;
      const settle = (problem: Problem): void => {
        if (turn !== newest) return;
        drew ||= problem === null;
        note.textContent = problem;
        note.hidden = problem === null || streaming;
        undrawn.textContent = source;
        const showSource = !drew && !streaming;
        element.classList.toggle("is-undrawn", showSource);
        if (showSource) element.append(undrawn);
        else undrawn.remove();
      };
      const failed = (error: unknown): void => {
        if (turn !== newest) return;
        drew = false;
        settle(problemFrom(error).slice(0, 120));
        note.hidden = false;
        element.classList.add("is-undrawn");
        element.append(undrawn);
      };
      try {
        const result = drawing.show(source, animate, replace);
        if (result instanceof Promise) void result.then(settle, failed);
        else settle(result);
      } catch (error) {
        failed(error);
      }
    },
    destroy: () => {
      newest += 1;
      doc.removeEventListener("conotes-theme", refresh);
      try {
        drawing.destroy();
      } catch {
        return;
      }
    },
  };
  return preview;
}
