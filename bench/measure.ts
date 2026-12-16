import { performance } from "node:perf_hooks";

export function measure(
  name: string,
  run: () => unknown,
  iterations = 20,
): void {
  run();
  const times: number[] = [];
  for (let index = 0; index < iterations; index += 1) {
    const start = performance.now();
    run();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)] ?? 0;
  console.log(
    `${name.padEnd(44)} ${median.toFixed(2).padStart(9)} ms median of ${String(iterations)}`,
  );
}
