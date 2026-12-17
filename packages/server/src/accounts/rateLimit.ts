import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";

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

const forwardingHeaders = new Set(["x-forwarded-for", "forwarded"]);

function plainAddress(address: string): string {
  return address.trim().replace(/^::ffff:/i, "");
}

export function checkClientAddressSource(source: ClientAddressSource): void {
  if (source.trustedProxy !== null && source.clientIpHeader !== null) {
    throw new Error(
      "Set CONOTES_TRUSTED_PROXY or CONOTES_CLIENT_IP_HEADER, not both",
    );
  }
  if (source.trustedProxy !== null && isIP(source.trustedProxy) === 0) {
    throw new Error(
      `CONOTES_TRUSTED_PROXY must be an IP address such as 127.0.0.1, not ${source.trustedProxy}`,
    );
  }
  if (
    source.clientIpHeader !== null &&
    forwardingHeaders.has(source.clientIpHeader.trim().toLowerCase())
  ) {
    throw new Error(
      `CONOTES_CLIENT_IP_HEADER cannot be ${source.clientIpHeader}: clients write it themselves. Set CONOTES_TRUSTED_PROXY to the proxy's address instead`,
    );
  }
}

function addressOrNull(value: string | undefined): string | null {
  const address = plainAddress(value ?? "");
  return isIP(address) === 0 ? null : address;
}

export function clientAddress(
  request: IncomingMessage,
  source: ClientAddressSource,
): string {
  const peer = plainAddress(request.socket.remoteAddress ?? "unknown");
  if (source.clientIpHeader !== null) {
    const given = request.headers[source.clientIpHeader.trim().toLowerCase()];
    return (typeof given === "string" ? addressOrNull(given) : null) ?? peer;
  }
  const forwarded = request.headers["x-forwarded-for"];
  if (
    source.trustedProxy === null ||
    peer !== plainAddress(source.trustedProxy) ||
    typeof forwarded !== "string"
  ) {
    return peer;
  }
  return addressOrNull(forwarded.split(",").at(-1)) ?? peer;
}
