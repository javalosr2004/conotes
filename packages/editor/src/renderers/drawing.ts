export interface Drawing {
  readonly element: HTMLElement;
  show(source: string, animate: boolean): string | null;
  destroy(): void;
}

export interface Renderer {
  language: string;
  name: string;
  create(doc: Document): Drawing;
}
