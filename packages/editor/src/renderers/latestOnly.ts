import type { Problem } from "./drawing";

export type Draw = (source: string, animate: boolean) => Promise<Problem>;

export function problemFrom(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  const line = text.split("\n")[0]?.replace(/:\s*$/, "") ?? "";
  return line === "" ? "This could not be drawn." : line;
}

export function latestOnly(draw: Draw): Draw {
  let running: Promise<unknown> = Promise.resolve();
  let newest = 0;
  return async (source, animate) => {
    newest += 1;
    const turn = newest;
    const before = running;
    const result = (async (): Promise<Problem> => {
      await before;
      if (turn !== newest) return null;
      try {
        return await draw(source, animate);
      } catch (error) {
        return problemFrom(error);
      }
    })();
    running = result;
    return result;
  };
}
