import type { Dispose } from "./api";

export interface Handlers<T> {
  add(handle: (value: T) => boolean): Dispose;
  offer(value: T): boolean;
}

export function handlers<T>(): Handlers<T> {
  let all: readonly { handle: (value: T) => boolean }[] = [];
  return {
    add(handle) {
      const item = { handle };
      all = [item, ...all];
      return () => {
        all = all.filter((other) => other !== item);
      };
    },
    offer: (value) => all.some(({ handle }) => handle(value)),
  };
}
