import type { ChartSpec } from "@conotes/protocol";
import { chartSpecSchema } from "@conotes/protocol";

interface Cut {
  end: number;
  closers: string;
}

function wholeValueCuts(text: string): Cut[] {
  const cuts: Cut[] = [];
  const open: string[] = [];
  let inString = false;
  let escaped = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
    } else if (char === '"') {
      inString = true;
    } else if (char === "{") {
      open.push("}");
    } else if (char === "[") {
      open.push("]");
    } else if (char === "}" || char === "]") {
      open.pop();
      cuts.push({ end: index + 1, closers: open.toReversed().join("") });
    }
  }
  return cuts;
}

function specFrom(json: string): ChartSpec | null {
  try {
    const parsed: unknown = JSON.parse(json);
    if (typeof parsed !== "object" || parsed === null) return null;
    const spec = chartSpecSchema.safeParse({ title: "", unit: "", ...parsed });
    return spec.success ? spec.data : null;
  } catch {
    return null;
  }
}

export function partialChartSpec(text: string): ChartSpec | null {
  const whole = specFrom(text);
  if (whole !== null) return whole;
  for (const cut of wholeValueCuts(text).toReversed()) {
    const spec = specFrom(text.slice(0, cut.end) + cut.closers);
    if (spec !== null) return spec;
  }
  return null;
}
