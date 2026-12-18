import type { Problem, Renderer } from "./drawing";

export interface Preview {
  readonly element: HTMLElement;
  show(source: string, options: { animate: boolean; streaming: boolean }): void;
  destroy(): void;
}

export function createPreview(doc: Document, renderer: Renderer): Preview {
  const element = doc.createElement("div");
  element.className = "drawing";
  const drawing = renderer.create(doc);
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
    show(source, { animate, streaming }) {
      redraw = () => {
        preview.show(source, { animate: false, streaming });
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
      const result = drawing.show(source, animate);
      if (result instanceof Promise) void result.then(settle);
      else settle(result);
    },
    destroy: () => {
      newest += 1;
      doc.removeEventListener("conotes-theme", refresh);
      drawing.destroy();
    },
  };
  return preview;
}
