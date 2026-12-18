import { chartRenderer } from "../nodes/chart/chartDrawing";
import { mathRenderer } from "../nodes/math/mathDrawing";
import { mermaidRenderer } from "../nodes/mermaid/mermaidDrawing";
import { svgRenderer } from "../nodes/svg/svgDrawing";
import type { Renderer } from "./drawing";

const renderers: readonly Renderer[] = [
  svgRenderer,
  chartRenderer,
  mathRenderer,
  mermaidRenderer,
];

export function rendererFor(language: string): Renderer | null {
  const word = language.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  return renderers.find(({ languages }) => languages.includes(word)) ?? null;
}
