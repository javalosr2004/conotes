import assert from "node:assert/strict";
import type { IncomingMessage } from "node:http";
import { test } from "node:test";
import { clientAddress } from "./rateLimit";

function request(
  peer: string,
  headers: Record<string, string>,
): IncomingMessage {
  return {
    socket: { remoteAddress: peer },
    headers,
  } as unknown as IncomingMessage;
}

test("a client header counts only when it holds one IP address", () => {
  const source = { trustedProxy: null, clientIpHeader: "Fly-Client-IP" };
  assert.equal(
    clientAddress(
      request("10.0.0.1", { "fly-client-ip": "203.0.113.9" }),
      source,
    ),
    "203.0.113.9",
  );
  for (const given of ["1.2.3.4, 203.0.113.9", "anything", ""]) {
    assert.equal(
      clientAddress(request("10.0.0.1", { "fly-client-ip": given }), source),
      "10.0.0.1",
    );
  }
});

test("a trusted proxy's last forwarded entry counts only when it is an IP address", () => {
  const source = { trustedProxy: "172.29.47.2", clientIpHeader: null };
  assert.equal(
    clientAddress(
      request("::ffff:172.29.47.2", {
        "x-forwarded-for": "198.51.100.1, 203.0.113.9",
      }),
      source,
    ),
    "203.0.113.9",
  );
  assert.equal(
    clientAddress(
      request("172.29.47.2", { "x-forwarded-for": "203.0.113.9, nonsense" }),
      source,
    ),
    "172.29.47.2",
  );
  assert.equal(
    clientAddress(
      request("172.29.47.3", { "x-forwarded-for": "203.0.113.9" }),
      source,
    ),
    "172.29.47.3",
  );
});
