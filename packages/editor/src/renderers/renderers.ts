import { createInlineMatchers } from "../inline/matchers";
import type { InlineMatchers } from "../inline/matchers";
import { chartRenderer } from "../nodes/chart/chartDrawing";
import { mathRenderer } from "../nodes/math/mathDrawing";
import { mermaidRenderer } from "../nodes/mermaid/mermaidDrawing";
import { svgRenderer } from "../nodes/svg/svgDrawing";
import type { Renderer } from "./drawing";

export interface Renderers {
  readonly inline: InlineMatchers;
  add(renderer: Renderer): () => void;
  find: (language: string) => Renderer | null;
  subscribe(listener: (languages: readonly string[]) => void): () => void;
}
export function languageWord(language: string): string {
  return language.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
}

export function createRenderers(): Renderers {
  const entries = new Map<string, Renderer>();
  const listeners = new Set<(languages: readonly string[]) => void>();
  function add(renderer: Renderer) {
    const keys = renderer.languages.map((language) =>
      language.trim().toLowerCase(),
    );
    for (const key of keys)
      if (!key || entries.has(key))
        throw new Error("Invalid or registered language: " + key);
    for (const key of keys) entries.set(key, renderer);
    for (const listener of listeners) listener(keys);
    return () => {
      if (!keys.some((key) => entries.get(key) === renderer)) return;
      for (const key of keys) entries.delete(key);
      for (const listener of listeners) listener(keys);
    };
  }
  add(svgRenderer);
  add(chartRenderer);
  add(mathRenderer);
  add(mermaidRenderer);
  return {
    inline: createInlineMatchers(),
    add,
    find(language: string): Renderer | null {
      return entries.get(languageWord(language)) ?? null;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export const rendererFor = createRenderers().find;
