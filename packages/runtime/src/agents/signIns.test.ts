import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { sealSecret } from "@conotes/core";
import type {
  AgentStatus,
  RuntimeToServerMessage,
  Sealed,
  SignInStep,
} from "@conotes/protocol";
import { fakeScenarios } from "./fake/scenarios";
import type { FakeAgent } from "./fake/fakeAgentCommand";
import { fakeSignInPage } from "./fake/fakeSignIn";
import { RuntimeHarness } from "../testing/runtimeHarness";

const signIn = { key: "sk-fake-4f2a", code: "WDJB-MJHT" };
const locked: FakeAgent = { scenario: fakeScenarios.reply, signIn };
const agentId = "locked";

type Status = Extract<RuntimeToServerMessage, { type: "runtime.status" }>;

function agentIn(message: Status): AgentStatus | undefined {
  return message.status.agents.find((agent) => agent.id === agentId);
}

function stepIs(kind: SignInStep["kind"]) {
  return (message: Status): boolean =>
    agentIn(message)?.signIn?.step.kind === kind;
}

async function stepAfter(
  harness: RuntimeHarness,
  after: number,
  kind: SignInStep["kind"],
): Promise<SignInStep> {
  const status = await harness.wait(
    "runtime.status",
    (message) =>
      harness.messages.indexOf(message) >= after && stepIs(kind)(message),
  );
  const step = agentIn(status)?.signIn?.step;
  if (step === undefined) throw new Error("No sign-in step");
  return step;
}

async function publicKeyOf(harness: RuntimeHarness): Promise<string> {
  return (await harness.wait("runtime.hello")).publicKey;
}

async function seal(
  harness: RuntimeHarness,
  requestId: string,
  values: Record<string, string>,
): Promise<Sealed> {
  return sealSecret(
    await publicKeyOf(harness),
    harness.runtime?.id ?? "",
    requestId,
    JSON.stringify(values),
  );
}

function requestIdOf(step: SignInStep): string {
  if (step.kind !== "enter")
    throw new Error(`Expected enter, got ${step.kind}`);
  return step.requestId;
}

function start(harness: RuntimeHarness, methodId: string): number {
  const mark = harness.messages.length;
  harness.send({ v: 1, type: "agent.signIn", agent: agentId, methodId });
  return mark;
}

function answer(
  harness: RuntimeHarness,
  requestId: string,
  sealed: Sealed,
): number {
  const mark = harness.messages.length;
  harness.send({
    v: 1,
    type: "agent.signInSecret",
    agent: agentId,
    requestId,
    sealed,
  });
  return mark;
}

test("a turn waits for sign-in with an API key, then runs", async () => {
  const harness = await RuntimeHarness.start({ [agentId]: locked });
  const turnId = harness.startTurn(randomUUID(), agentId);
  const needs = await harness.wait(
    "runtime.status",
    (message) => agentIn(message)?.state === "needs-sign-in",
  );
  assert.deepEqual(
    agentIn(needs)?.signInMethods?.map((method) => method.id),
    ["api-key", "browser"],
  );
  assert.equal(
    harness.ofTurn(turnId).some((m) => m.type === "turn.ended"),
    false,
  );

  const asked = await stepAfter(harness, start(harness, "api-key"), "enter");
  assert.deepEqual(asked.kind === "enter" && asked.fields, [
    { name: "key", title: "API key" },
  ]);
  const requestId = requestIdOf(asked);
  answer(
    harness,
    requestId,
    await seal(harness, requestId, { key: signIn.key }),
  );
  const done = await harness.wait("runtime.status", stepIs("done"));
  assert.equal(agentIn(done)?.state, "ready");
  const ended = await harness.wait("turn.ended", (m) => m.turnId === turnId);
  assert.deepEqual(ended.result, { kind: "finished", stopReason: "end_turn" });
  assert.ok(!JSON.stringify(harness.messages).includes(signIn.key));
});

test("a browser sign-in opens a link, takes the code back and refuses replays", async () => {
  const harness = await RuntimeHarness.start({ [agentId]: locked });
  harness.startTurn(randomUUID(), agentId);
  await harness.wait(
    "runtime.status",
    (m) => agentIn(m)?.state === "needs-sign-in",
  );

  const first = requestIdOf(
    await stepAfter(harness, start(harness, "api-key"), "enter"),
  );
  const firstSealed = await seal(harness, first, { key: "sk-wrong" });
  const browser = start(harness, "browser");
  const opened = await stepAfter(harness, browser, "open");
  assert.ok(opened.kind === "open" && opened.url.startsWith(fakeSignInPage));
  const asked = await stepAfter(harness, browser, "enter");
  assert.ok(asked.kind === "enter" && asked.url?.startsWith(fakeSignInPage));
  const requestId = requestIdOf(asked);

  answer(harness, first, firstSealed);
  const refused = await stepAfter(
    harness,
    answer(harness, requestId, firstSealed),
    "failed",
  );
  assert.deepEqual(refused, {
    kind: "failed",
    error: "What you entered could not be opened on this computer. Try again.",
  });

  const again = requestIdOf(
    await stepAfter(harness, start(harness, "browser"), "enter"),
  );
  const code = await seal(harness, again, { code: signIn.code });
  await stepAfter(harness, answer(harness, again, code), "done");
  await harness.wait("runtime.status", (message) =>
    message.status.agents.some(
      (agent) => agent.id === agentId && agent.commands !== undefined,
    ),
  );
  const statuses = (): number =>
    harness.messages.filter((m) => m.type === "runtime.status").length;
  const settled = statuses();
  answer(harness, again, code);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(statuses(), settled);
});

test("a wrong key fails, cancel stops, and an unanswered sign-in times out", async () => {
  const harness = await RuntimeHarness.start({ [agentId]: locked });
  await harness.restart({ [agentId]: locked }, { signInTimeoutMs: 2000 });
  const chatId = randomUUID();
  const turnId = harness.startTurn(chatId, agentId);
  await harness.wait(
    "runtime.status",
    (m) => agentIn(m)?.state === "needs-sign-in",
  );

  const requestId = requestIdOf(
    await stepAfter(harness, start(harness, "api-key"), "enter"),
  );
  const wrong = await seal(harness, requestId, { key: "sk-wrong" });
  assert.deepEqual(
    await stepAfter(harness, answer(harness, requestId, wrong), "failed"),
    {
      kind: "failed",
      error: "That API key was not accepted",
    },
  );

  await stepAfter(harness, start(harness, "api-key"), "enter");
  const cancelling = harness.messages.length;
  harness.send({ v: 1, type: "agent.signInCancel", agent: agentId });
  const cancelled = await harness.wait(
    "runtime.status",
    (m) =>
      harness.messages.indexOf(m) >= cancelling &&
      agentIn(m)?.signIn === undefined,
  );
  assert.equal(agentIn(cancelled)?.state, "needs-sign-in");

  const timing = start(harness, "api-key");
  await stepAfter(harness, timing, "enter");
  assert.deepEqual(await stepAfter(harness, timing, "failed"), {
    kind: "failed",
    error: "Sign-in timed out. Try again.",
  });

  harness.send({ v: 1, type: "turn.cancel", chatId, turnId });
  const ended = await harness.wait("turn.ended", (m) => m.turnId === turnId);
  assert.deepEqual(ended.result, { kind: "finished", stopReason: "cancelled" });
});

test("a turn waiting on a terminal sign-in runs once another turn gets through or on its next retry", async () => {
  const harness = await RuntimeHarness.start({});
  const terminalFile = join(harness.stateDir, "logged-in");
  const term = { scenario: fakeScenarios.reply, signIn: { terminalFile } };
  await harness.restart({ [agentId]: term });
  const first = harness.startTurn(randomUUID(), agentId);
  const needs = await harness.wait(
    "runtime.status",
    (m) => agentIn(m)?.state === "needs-sign-in",
  );
  assert.equal(agentIn(needs)?.signInMethods, undefined);
  assert.match(agentIn(needs)?.message ?? "", /in a terminal on this computer/);

  await writeFile(terminalFile, "ok");
  const second = harness.startTurn(randomUUID(), agentId);
  for (const turnId of [second, first]) {
    const ended = await harness.wait(
      "turn.ended",
      (m) => m.turnId === turnId,
      3000,
    );
    assert.deepEqual(ended.result, {
      kind: "finished",
      stopReason: "end_turn",
    });
  }

  await rm(terminalFile);
  await harness.restart({ [agentId]: term }, { signInRetryMs: 300 });
  const alone = harness.startTurn(randomUUID(), agentId);
  const waiting = harness.messages.length;
  await harness.wait(
    "runtime.status",
    (m) =>
      harness.messages.indexOf(m) >= waiting &&
      agentIn(m)?.state === "needs-sign-in",
  );
  await writeFile(terminalFile, "ok");
  const ended = await harness.wait(
    "turn.ended",
    (m) => m.turnId === alone,
    3000,
  );
  assert.deepEqual(ended.result, { kind: "finished", stopReason: "end_turn" });
});

test("a sign-in the agent accepted wakes the waiting turn even if cancel raced it", async () => {
  const harness = await RuntimeHarness.start({ [agentId]: locked });
  const turnId = harness.startTurn(randomUUID(), agentId);
  await harness.wait(
    "runtime.status",
    (m) => agentIn(m)?.state === "needs-sign-in",
  );
  const requestId = requestIdOf(
    await stepAfter(harness, start(harness, "api-key"), "enter"),
  );
  const sealed = await seal(harness, requestId, { key: signIn.key });
  await stepAfter(harness, answer(harness, requestId, sealed), "working");
  harness.send({ v: 1, type: "agent.signInCancel", agent: agentId });

  const other = harness.startTurn(randomUUID(), agentId);
  for (const id of [other, turnId]) {
    const ended = await harness.wait(
      "turn.ended",
      (m) => m.turnId === id,
      3000,
    );
    assert.deepEqual(ended.result, {
      kind: "finished",
      stopReason: "end_turn",
    });
  }
});

test("a sign-in that times out while the agent signs in another way ends signed in", async () => {
  const harness = await RuntimeHarness.start({});
  const terminalFile = join(harness.stateDir, "logged-in");
  await harness.restart(
    { [agentId]: { ...locked, signIn: { ...signIn, terminalFile } } },
    { signInTimeoutMs: 1000 },
  );
  const turnId = harness.startTurn(randomUUID(), agentId);
  await harness.wait(
    "runtime.status",
    (m) => agentIn(m)?.state === "needs-sign-in",
  );
  const timing = start(harness, "api-key");
  await stepAfter(harness, timing, "enter");
  await writeFile(terminalFile, "ok");
  await stepAfter(harness, timing, "failed");

  const ended = await harness.wait(
    "turn.ended",
    (m) => m.turnId === turnId,
    3000,
  );
  assert.deepEqual(ended.result, { kind: "finished", stopReason: "end_turn" });
  const last = harness.messages.findLast((m) => m.type === "runtime.status");
  assert.ok(last?.type === "runtime.status");
  assert.equal(agentIn(last)?.state, "ready");
  assert.deepEqual(agentIn(last)?.signIn?.step, { kind: "done" });
});

test("the local runtime keeps its own key pair, readable only by its owner", async () => {
  const harness = await RuntimeHarness.start({});
  const first = await publicKeyOf(harness);
  const file = join(harness.home, ".conotes", "runtime-key.json");
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  await harness.restart({});
  const hellos = harness.messages.filter((m) => m.type === "runtime.hello");
  assert.equal(hellos.length, 2);
  assert.equal(
    hellos[1]?.type === "runtime.hello" && hellos[1].publicKey,
    first,
  );
});

test("an agent that reports its sign-in shows it before any turn, and a check finds a terminal sign-in", async () => {
  const harness = await RuntimeHarness.start({});
  const terminalFile = join(harness.stateDir, "logged-in");
  await harness.restart({
    [agentId]: {
      scenario: fakeScenarios.reply,
      signIn: { terminalFile },
      reportsSignIn: true,
      catalog: { signInCommand: "fake login" },
    },
  });
  const needs = await harness.wait(
    "runtime.status",
    (m) => agentIn(m)?.state === "needs-sign-in",
  );
  assert.equal(agentIn(needs)?.signInCommand, "fake login");
  assert.match(agentIn(needs)?.message ?? "", /in a terminal on this computer/);
  await writeFile(terminalFile, "ok");
  const checking = harness.messages.length;
  harness.send({
    v: 1,
    type: "runtime.configure",
    change: { kind: "agents.check" },
  });
  await harness.wait(
    "runtime.status",
    (m) =>
      harness.messages.indexOf(m) >= checking && agentIn(m)?.state === "ready",
  );
});

test("a check clears a sign-in problem the agent cannot report, so the next turn tries again", async () => {
  const harness = await RuntimeHarness.start({});
  const terminalFile = join(harness.stateDir, "logged-in");
  await harness.restart({
    [agentId]: { scenario: fakeScenarios.reply, signIn: { terminalFile } },
  });
  const hello = await harness.wait("runtime.hello", (m) =>
    m.status.agents.some((agent) => agent.id === agentId),
  );
  assert.equal(hello.status.agents[0]?.state, "ready");
  const first = harness.startTurn(randomUUID(), agentId);
  await harness.wait(
    "runtime.status",
    (m) => agentIn(m)?.state === "needs-sign-in",
  );
  await writeFile(terminalFile, "ok");
  harness.send({
    v: 1,
    type: "runtime.configure",
    change: { kind: "agents.check" },
  });
  const ended = await harness.wait(
    "turn.ended",
    (m) => m.turnId === first,
    5000,
  );
  assert.deepEqual(ended.result, { kind: "finished", stopReason: "end_turn" });
});
