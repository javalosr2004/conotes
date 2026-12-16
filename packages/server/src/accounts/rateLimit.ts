export class RateLimit {
  private readonly attempts = new Map<
    string,
    { count: number; until: number }
  >();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  allow(key: string): boolean {
    const now = this.now();
    for (const [known, window] of this.attempts) {
      if (window.until <= now) this.attempts.delete(known);
    }
    const window = this.attempts.get(key) ?? {
      count: 0,
      until: now + this.windowMs,
    };
    window.count += 1;
    this.attempts.set(key, window);
    return window.count <= this.limit;
  }
}
