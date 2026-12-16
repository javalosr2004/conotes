import type { IncomingMessage } from "node:http";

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

  forgive(key: string): void {
    const window = this.attempts.get(key);
    if (window !== undefined) window.count -= 1;
  }
}

export function clientAddress(
  request: IncomingMessage,
  trustedProxy: string | null,
): string {
  const peer = (request.socket.remoteAddress ?? "unknown").replace(
    /^::ffff:/,
    "",
  );
  const forwarded = request.headers["x-forwarded-for"];
  if (peer !== trustedProxy || typeof forwarded !== "string") return peer;
  const last = forwarded.split(",").at(-1)?.trim() ?? "";
  return last === "" ? peer : last;
}
