export class WritePause {
  private writing = 0;
  private paused: Promise<void> | null = null;
  private drained: (() => void)[] = [];

  async during<T>(write: () => Promise<T>): Promise<T> {
    while (this.paused !== null) await this.paused;
    this.writing += 1;
    try {
      return await write();
    } finally {
      this.writing -= 1;
      if (this.writing === 0) {
        for (const resume of this.drained.splice(0)) resume();
      }
    }
  }

  async hold<T>(work: () => Promise<T>): Promise<T> {
    for (;;) {
      if (this.paused !== null) await this.paused;
      else if (this.writing > 0) {
        await new Promise<void>((resume) => this.drained.push(resume));
      } else break;
    }
    let resume = (): void => undefined;
    this.paused = new Promise((done) => {
      resume = done;
    });
    try {
      return await work();
    } finally {
      this.paused = null;
      resume();
    }
  }
}
