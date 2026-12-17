import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export function newHookNonce(): string {
  return randomBytes(12).toString("base64url");
}

export function hookToken(
  key: string,
  workspaceId: string,
  jobId: string,
  nonce: string,
): string {
  return createHmac("sha256", key)
    .update(`hook\0${workspaceId}\0${jobId}\0${nonce}`)
    .digest("base64url");
}

export function sameToken(expected: string, given: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}
