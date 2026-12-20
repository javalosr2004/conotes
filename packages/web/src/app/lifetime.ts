import type { Dispose } from "./api";
export function lifetime(): {
  track: (stop: Dispose) => Dispose;
  dispose: Dispose;
} {
  const disposers = new Set<Dispose>();
  let disposed = false;
  function track(stop: Dispose) {
    const undo = () => {
      if (disposers.delete(undo)) stop();
    };
    disposers.add(undo);
    if (disposed) undo();
    return undo;
  }
  return {
    track,
    dispose() {
      disposed = true;
      for (const stop of [...disposers]) stop();
    },
  };
}
