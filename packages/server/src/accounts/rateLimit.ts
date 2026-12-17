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

export interface ClientAddressSource {
  trustedProxy: string | null;
  clientIpHeader: string | null;
}

export function clientAddress(
  request: IncomingMessage,
  source: ClientAddressSource,
): string {
  const peer = (request.socket.remoteAddress ?? "unknown").replace(
    /^::ffff:/,
    "",
  );
  if (source.clientIpHeader !== null) {
    const given = request.headers[source.clientIpHeader.toLowerCase()];
    return typeof given === "string" && given.trim() !== ""
      ? given.trim()
      : peer;
  }
  const forwarded = request.headers["x-forwarded-for"];
  if (peer !== source.trustedProxy || typeof forwarded !== "string") {
    return peer;
  }
  const last = forwarded.split(",").at(-1)?.trim() ?? "";
  return last === "" ? peer : last;
}
