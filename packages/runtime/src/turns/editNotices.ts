export type EditTool = "edit_start" | "edit_end";

interface Waiter {
  tool: EditTool;
  act: () => void;
  give: () => void;
}

export class EditNotices {
  private readonly unclaimed: { id: string; tool: EditTool }[] = [];
  private readonly waiting: Waiter[] = [];
  private released = false;

  constructor(private readonly fallbackMs: number) {}

  noticed(id: string, tool: EditTool): void {
    const waiter = this.waiting.find((item) => item.tool === tool);
    if (waiter === undefined) this.unclaimed.push({ id, tool });
    else waiter.act();
  }

  finished(id: string): void {
    const index = this.unclaimed.findIndex((item) => item.id === id);
    if (index !== -1) this.unclaimed.splice(index, 1);
  }

  awaiting(tool: EditTool): boolean {
    return this.unclaimed.some((item) => item.tool === tool);
  }

  reached<T>(tool: EditTool, act: () => T, otherwise: T): Promise<T> {
    if (this.released) return Promise.resolve(otherwise);
    const index = this.unclaimed.findIndex((item) => item.tool === tool);
    if (index !== -1) {
      this.unclaimed.splice(index, 1);
      return Promise.resolve(act());
    }
    return new Promise((resolve) => {
      const settle = (value: () => T): void => {
        clearTimeout(timer);
        this.waiting.splice(this.waiting.indexOf(waiter), 1);
        resolve(value());
      };
      const waiter: Waiter = {
        tool,
        act: () => {
          settle(act);
        },
        give: () => {
          settle(() => otherwise);
        },
      };
      const timer = setTimeout(waiter.act, this.fallbackMs);
      this.waiting.push(waiter);
    });
  }

  release(): void {
    this.released = true;
    for (const waiter of [...this.waiting]) waiter.give();
  }
}
