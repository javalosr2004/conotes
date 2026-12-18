import { readChart } from "./chartSpec";
import type { ChartReading } from "./chartSpec";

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

const triedCuts = 4;

function parsed(json: string): { value: unknown } | null {
  try {
    const value: unknown = JSON.parse(json);
    return { value };
  } catch {
    return null;
  }
}

export function readPartialChart(text: string): ChartReading {
  const whole = parsed(text);
  if (whole !== null) return readChart(whole.value);
  for (const cut of wholeValueCuts(text).slice(-triedCuts).toReversed()) {
    const json = parsed(text.slice(0, cut.end) + cut.closers);
    const reading = json === null ? null : readChart(json.value);
    if (reading !== null && !("problem" in reading)) return reading;
  }
  return { problem: "This chart's JSON isn't complete." };
}
