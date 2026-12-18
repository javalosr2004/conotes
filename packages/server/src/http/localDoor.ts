import { createHmac, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";

export const localKeyHeader = "x-conotes-key";

const loopbackHosts = new Set(["127.0.0.1", "localhost", "[::1]"]);

function same(expected: string, given: unknown): boolean {
  if (typeof given !== "string") return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

function loopback(request: IncomingMessage): boolean {
  const host = request.headers.host;
  if (host === undefined) return false;
  try {
    return loopbackHosts.has(new URL(`http://${host}`).hostname);
  } catch {
    return false;
  }
}

function ownOrigin(request: IncomingMessage): string {
  return `http://${request.headers.host ?? ""}`;
}

export class LocalDoor {
  constructor(private readonly key: string) {}

  keyForPage(request: IncomingMessage): string | null {
    return loopback(request) && request.headers.origin === ownOrigin(request)
      ? this.key
      : null;
  }

  fromThisApp(request: IncomingMessage): boolean {
    const origin = request.headers.origin;
    return (
      loopback(request) &&
      (origin === undefined || origin === ownOrigin(request))
    );
  }

  hasKey(request: IncomingMessage): boolean {
    return (
      this.fromThisApp(request) &&
      same(this.key, request.headers[localKeyHeader])
    );
  }

  isKey(given: unknown): boolean {
    return same(this.key, given);
  }

  filesCapability(workspaceId: string): string {
    return createHmac("sha256", this.key)
      .update(`files\0${workspaceId}`)
      .digest("base64url");
  }

  mayReadFiles(workspaceId: string, capability: string): boolean {
    return same(this.filesCapability(workspaceId), capability);
  }
}
