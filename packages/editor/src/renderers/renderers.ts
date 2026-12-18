import { chartRenderer } from "../nodes/chart/chartDrawing";
import { svgRenderer } from "../nodes/svg/svgDrawing";
import type { Renderer } from "./drawing";

const renderers: readonly Renderer[] = [svgRenderer, chartRenderer];

export const drawnLanguages = renderers.map((renderer) => renderer.language);

export function rendererFor(language: string): Renderer | null {
  const word = language.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  return renderers.find((renderer) => renderer.language === word) ?? null;
}
