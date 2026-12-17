import type { Clock } from "../jobs/clock";

export class FakeClock implements Clock {
  private readonly sleepers = new Set<{ time: number; wake: () => void }>();

  constructor(public time: number) {}

  now = (): number => this.time;

  wakeAt = (time: number, wake: () => void): (() => void) => {
    const sleeper = { time, wake };
    this.sleepers.add(sleeper);
    return () => {
      this.sleepers.delete(sleeper);
    };
  };

  set(iso: string): void {
    this.time = Date.parse(iso);
    for (const sleeper of [...this.sleepers]) {
      if (sleeper.time > this.time) continue;
      this.sleepers.delete(sleeper);
      sleeper.wake();
    }
  }
}
