export interface Clock {
  now: () => number;
  wakeAt: (time: number, wake: () => void) => () => void;
}

const longestTimeoutMs = 2 ** 31 - 1;

export const systemClock: Clock = {
  now: () => Date.now(),
  wakeAt: (time, wake) => {
    const timer = setTimeout(
      wake,
      Math.min(longestTimeoutMs, Math.max(0, time - Date.now())),
    );
    return () => {
      clearTimeout(timer);
    };
  },
};
