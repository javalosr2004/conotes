import { AsyncLocalStorage } from "node:async_hooks";

interface Turn {
  ended: boolean;
}

export class WritePause {
  private readonly turns = new AsyncLocalStorage<Turn>();
  private writing = 0;
  private holding: Promise<void> | null = null;
  private drained: (() => void)[] = [];

  async during<T>(write: () => Promise<T>): Promise<T> {
    if (this.turns.getStore()?.ended !== false) {
      while (this.holding !== null) await this.holding;
    }
    const turn: Turn = { ended: false };
    this.writing += 1;
    try {
      return await this.turns.run(turn, write);
    } finally {
      turn.ended = true;
      this.writing -= 1;
      if (this.writing === 0) {
        for (const resume of this.drained.splice(0)) resume();
      }
    }
  }

  async hold<T>(work: () => Promise<T>): Promise<T> {
    while (this.holding !== null) await this.holding;
    let release = (): void => undefined;
    this.holding = new Promise((done) => {
      release = done;
    });
    try {
      if (this.writing > 0) {
        await new Promise<void>((resume) => this.drained.push(resume));
      }
      return await work();
    } finally {
      this.holding = null;
      release();
    }
  }
}
