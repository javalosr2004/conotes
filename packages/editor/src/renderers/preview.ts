import type { Renderer } from "./drawing";

export interface Preview {
  readonly element: HTMLElement;
  show(source: string, options: { animate: boolean; streaming: boolean }): void;
  destroy(): void;
}

export function createPreview(doc: Document, renderer: Renderer): Preview {
  const element = doc.createElement("div");
  element.className = "drawing";
  element.dataset.language = renderer.language;
  const drawing = renderer.create(doc);
  const note = doc.createElement("p");
  note.className = "drawing-note";
  note.hidden = true;
  element.append(drawing.element, note);
  return {
    element,
    show(source, { animate, streaming }) {
      const problem = drawing.show(source, animate);
      note.textContent = problem ?? "";
      note.hidden = problem === null || streaming;
    },
    destroy: () => {
      drawing.destroy();
    },
  };
}
