import type { Found, MatchRequest } from "./findMatches";

export type MatchRunner = (request: MatchRequest) => Promise<Found[][]>;

export interface MatchWorker {
  onmessage: ((event: MessageEvent) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: unknown): void;
  terminate(): void;
}

const tooSlow = "Matching took too long. Use a simpler pattern";

export function createMatchRunner(
  openWorker: () => MatchWorker,
  { answerMs = 1000, startMs = 15_000, attempts = 2 } = {},
): MatchRunner {
  let ready: Promise<MatchWorker> | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const next = <T>(
    worker: MatchWorker,
    waitMs: number,
    problem: string,
    start: () => void = () => undefined,
  ): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const stop = (reason: string): void => {
        clearTimeout(timer);
        worker.terminate();
        ready = null;
        reject(new Error(reason));
      };
      const timer = setTimeout(() => {
        stop(problem);
      }, waitMs);
      worker.onmessage = (event: MessageEvent<T>) => {
        clearTimeout(timer);
        resolve(event.data);
      };
      worker.onerror = (event) => {
        stop(event.message || "Matching stopped working");
      };
      start();
    });

  const open = async (): Promise<MatchWorker> => {
    const worker = openWorker();
    await next(worker, startMs, "Matching could not start");
    return worker;
  };

  const run = async (request: MatchRequest): Promise<Found[][]> => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        ready ??= open();
        const worker = await ready;
        return await next<Found[][]>(worker, answerMs, tooSlow, () => {
          worker.postMessage(request);
        });
      } catch (error) {
        ready = null;
        if (attempt >= attempts) throw error;
      }
    }
  };

  return (request) => {
    const result = queue.then(() => run(request));
    queue = result.catch(() => undefined);
    return result;
  };
}

export const matchInWorker = createMatchRunner(
  () =>
    new Worker(new URL("./matchWorker.ts", import.meta.url), {
      type: "module",
    }),
);
