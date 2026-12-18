const sliceMs = 50;

export type DrawInTurn = (chip: HTMLElement, draw: () => void) => void;

export function createDrawInTurn(): DrawInTurn {
  const waiting: { chip: HTMLElement; draw: () => void }[] = [];
  let scheduled = false;
  let spent = 0;

  const timed = (draw: () => void): void => {
    const start = performance.now();
    draw();
    spent += performance.now() - start;
  };
  const scheduleSlice = (): void => {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      spent = 0;
      while (spent < sliceMs) {
        const next = waiting.shift();
        if (next === undefined) return;
        if (next.chip.isConnected) timed(next.draw);
      }
      scheduleSlice();
    }, 0);
  };

  return (chip, draw) => {
    scheduleSlice();
    if (spent < sliceMs && waiting.length === 0) timed(draw);
    else waiting.push({ chip, draw });
  };
}
