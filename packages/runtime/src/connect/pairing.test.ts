import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { json } from "node:stream/consumers";
import { after, test } from "node:test";
import { temporaryFolder } from "../testing/runtimeHarness";
import { pairSeveral } from "./pairing";

async function olderServer(workspaceId: string): Promise<string> {
  const token = "t".repeat(43);
  const server = createServer((request, response) => {
    void json(request).then((body) => {
      const answer = (status: number, value: object): void => {
        response.writeHead(status, { "Content-Type": "application/json" });
        response.end(JSON.stringify(value));
      };
      if (request.url === "/api/pairing/state") {
        answer(200, {
          state: "approved",
          runtimeId: randomUUID(),
          token,
          workspaceId,
          workspaceName: "Team notes",
          owner: "Ana",
        });
      } else if (JSON.stringify(body).includes("joining")) {
        answer(400, {
          code: "bad-request",
          message: "Check the details and try again",
        });
      } else {
        answer(200, {
          pairingId: token,
          code: "WDJB-MJHT",
          expiresAt: new Date().toISOString(),
        });
      }
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  after(() => {
    server.close();
    server.closeAllConnections();
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("The server has no port");
  }
  return `http://127.0.0.1:${String(address.port)}`;
}

test("a server that connects one workspace at a time still connects the first, and says why it cannot add another", async () => {
  const workspaceId = randomUUID();
  const origin = await olderServer(workspaceId);
  const home = await temporaryFolder("conotes-pairing-home-");
  const join = (has: string[]) =>
    pairSeveral(
      home,
      origin,
      "Laptop",
      has,
      () => undefined,
      10,
      new AbortController().signal,
    );
  const connected = await join([]);
  assert.deepEqual(
    connected.map((connection) => [connection.server, connection.workspaceId]),
    [[origin, workspaceId]],
  );
  await assert.rejects(join([workspaceId]), /older CoNotes/);
});
