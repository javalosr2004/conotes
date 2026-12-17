import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { ClientMessage, RuntimeStatus } from "@conotes/protocol";
import type { Role } from "./agentContext";
import {
  FakeRuntime,
  fakeRuntimeKey,
  fakeRuntimeStatus,
} from "../testing/fakeRuntime";
import { TestClient } from "../testing/testClient";
import { eventually, makeWorkspace } from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";

const roles = new Map<string, Role | null>([
  ["alice", "owner"],
  ["bob", "editor"],
  ["guest", null],
]);
const options = {
  saveDelayMs: 600_000,
  snapshotDelayMs: 600_000,
  accessOf: (userId: string) => ({
    role: roles.get(userId) ?? null,
    pages: [],
  }),
};
const alice = { userId: "alice", name: "Alice" };
const bob = { userId: "bob", name: "Bob" };
const requestId = randomUUID();
const sealed = {
  key: fakeRuntimeKey,
  iv: "IUK3UvSGjtr24MK3",
  data: "Y2lwaGVydGV4dC1vbmx5LTdmM2E=",
};

function signedOut(step: "working" | "enter"): RuntimeStatus {
  const [agent] = fakeRuntimeStatus.agents;
  if (agent === undefined) throw new Error("The fake runtime has no agent");
  return {
    ...fakeRuntimeStatus,
    agents: [
      {
        ...agent,
        state: "needs-sign-in",
        signInMethods: [{ id: "api-key", name: "Use an API key" }],
        ...(step === "enter"
          ? {
              signIn: {
                methodId: "api-key",
                step: {
                  kind: "enter",
                  requestId,
                  message: "Paste your API key",
                  fields: [{ name: "key", title: "API key" }],
                },
              },
            }
          : {}),
      },
    ],
  };
}

async function person(host: WorkspaceHost, userId: string) {
  const client = new TestClient(host, randomUUID(), userId, userId);
  await client.joined;
  return client;
}

async function outcome(
  client: TestClient,
  message: ClientMessage,
): Promise<string> {
  return client.request(message).then(
    () => "relayed",
    (error: unknown) => (error instanceof Error ? error.message : "refused"),
  );
}

async function setUp() {
  const host = await WorkspaceHost.open(
    await makeWorkspace({ "Plan.md": "# Plan\n" }),
    options,
  );
  const mac = await FakeRuntime.attach(
    host,
    alice,
    "alice-mac",
    signedOut("working"),
  );
  const bobs = await FakeRuntime.attach(
    host,
    bob,
    "bob-mac",
    signedOut("enter"),
  );
  return { host, mac, bobs };
}

test("a sign-in goes only from a computer's owner to that computer", async () => {
  const { host, mac, bobs } = await setUp();
  const ana = await person(host, "alice");
  const ben = await person(host, "bob");
  const guest = await person(host, "guest");
  const start = (
    runtimeId: string,
  ): Extract<ClientMessage, { type: "agent.signIn" }> => ({
    v: 1,
    type: "agent.signIn",
    runtimeId,
    agent: "fake",
    methodId: "api-key",
  });

  assert.equal(await outcome(ana, start(mac.id)), "relayed");
  assert.deepEqual(await mac.waitFor("agent.signIn"), {
    v: 1,
    type: "agent.signIn",
    agent: "fake",
    methodId: "api-key",
  });
  assert.equal(
    await outcome(ben, start(mac.id)),
    "Only the computer's owner can sign its agents in",
  );
  assert.equal(
    await outcome(guest, start(mac.id)),
    "Only members of this workspace can do that",
  );
  assert.equal(
    await outcome(ana, start(bobs.id)),
    "Only the computer's owner can sign its agents in",
  );
  assert.equal(
    await outcome(ana, { ...start(mac.id), methodId: "made-up" }),
    "Fake does not offer that sign-in",
  );
  assert.equal(
    await outcome(ana, { ...start(mac.id), agent: "missing" }),
    "That computer has no agent missing",
  );
  assert.equal(
    bobs.sent.filter((message) => message.type.startsWith("agent.")).length,
    0,
  );
  await host.close();
});

test("a sealed secret is relayed once a computer asks for it, and never kept", async () => {
  const { host, mac } = await setUp();
  const ana = await person(host, "alice");
  const ben = await person(host, "bob");
  const logged: unknown[] = [];
  const log = (...items: unknown[]): void => {
    logged.push(...items);
  };
  const original = { error: console.error, log: console.log };
  console.error = log;
  console.log = log;
  try {
    const secret: ClientMessage = {
      v: 1,
      type: "agent.signInSecret",
      runtimeId: mac.id,
      agent: "fake",
      requestId,
      sealed,
    };
    assert.equal(
      await outcome(ana, secret),
      "That sign-in is no longer waiting for this",
    );
    await mac.receive({
      v: 1,
      type: "runtime.status",
      status: signedOut("enter"),
    });
    assert.equal(
      await outcome(ben, secret),
      "Only the computer's owner can sign its agents in",
    );
    assert.equal(
      await outcome(ana, { ...secret, requestId: randomUUID() }),
      "That sign-in is no longer waiting for this",
    );
    assert.equal(await outcome(ana, secret), "relayed");
    assert.deepEqual(await mac.waitFor("agent.signInSecret"), {
      v: 1,
      type: "agent.signInSecret",
      agent: "fake",
      requestId,
      sealed,
    });
    assert.equal(
      await outcome(ana, {
        v: 1,
        type: "agent.signInCancel",
        runtimeId: mac.id,
        agent: "fake",
      }),
      "relayed",
    );
    await mac.waitFor("agent.signInCancel");
    await mac.detach();
    assert.equal(await outcome(ana, secret), "That computer is offline");
  } finally {
    console.error = original.error;
    console.log = original.log;
  }
  const kept = JSON.stringify(logged) + JSON.stringify(ana.messages);
  assert.ok(!kept.includes(sealed.data));
  await host.close();
});

test("the owner sees the computer's public key and sign-in progress live", async () => {
  const { host, mac } = await setUp();
  const ana = await person(host, "alice");
  assert.equal(
    ana.last("runtimes.listed")?.runtimes[0]?.publicKey,
    fakeRuntimeKey,
  );
  await mac.receive({
    v: 1,
    type: "runtime.status",
    status: signedOut("enter"),
  });
  const changed = await eventually(() => ana.last("runtime.changed"));
  assert.equal(changed.runtime.agents[0]?.signIn?.step.kind, "enter");
  await host.close();
});
