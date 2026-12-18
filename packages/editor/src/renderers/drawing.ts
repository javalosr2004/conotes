export type Problem = string | null;

export interface Drawing {
  readonly element: HTMLElement;
  show(source: string, animate: boolean): Problem | Promise<Problem>;
  destroy(): void;
}

export interface Renderer {
  languages: readonly string[];
  create(doc: Document): Drawing;
}
