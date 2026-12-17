import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { PermissionDefault } from "@conotes/protocol";
import { fakeJob, fakeScenarios } from "../agents/fake/scenarios";
import { RuntimeHarness } from "../testing/runtimeHarness";

const created = "Created the job Hourly digest: Every hour at :00.";

async function jobTurn(policy: PermissionDefault) {
  const harness = await RuntimeHarness.start({
    fake: { scenario: fakeScenarios.createJob },
  });
  if (policy !== "ask") {
    harness.send({
      v: 1,
      type: "runtime.configure",
      change: { kind: "permissions", permissionDefault: policy },
    });
    await harness.wait(
      "runtime.status",
      (message) => message.status.permissionDefault === policy,
    );
  }
  harness.answer = (message) =>
    message.type === "tool.call"
      ? {
          v: 1,
          type: "tool.result",
          chatId: message.chatId,
          turnId: message.turnId,
          requestId: message.requestId,
          text: created,
          isError: false,
        }
      : null;
  const turnId = harness.startTurn(randomUUID(), "fake");
  return { harness, turnId };
}

function asked(harness: RuntimeHarness, turnId: string): string[] {
  return harness
    .events(turnId)
    .flatMap((event) =>
      typeof event === "object" &&
      event !== null &&
      "type" in event &&
      event.type === "permission.asked" &&
      "requestId" in event &&
      typeof event.requestId === "string"
        ? [event.requestId]
        : [],
    );
}

test("create_job asks first, then goes to the server as one tool call and returns its answer", async () => {
  const { harness, turnId } = await jobTurn("ask");
  const permission = await harness.wait(
    "turn.event",
    (message) =>
      message.turnId === turnId && message.event.type === "permission.asked",
  );
  assert.equal(
    harness.messages.some((message) => message.type === "tool.call"),
    false,
  );
  if (permission.event.type !== "permission.asked") throw new Error("asked");
  assert.equal(permission.event.title, "conotes: create_job");
  harness.send({
    v: 1,
    type: "permission.answer",
    chatId: permission.chatId,
    turnId,
    requestId: permission.event.requestId,
    optionId: "allow",
  });
  const call = await harness.wait("tool.call");
  assert.equal(call.name, "create_job");
  assert.deepEqual(call.input, fakeJob);
  await harness.wait("turn.ended", (message) => message.turnId === turnId);
  const finished = harness
    .events(turnId)
    .find(
      (event) =>
        typeof event === "object" &&
        event !== null &&
        "type" in event &&
        event.type === "step.finished",
    );
  assert.deepEqual(finished, {
    type: "step.finished",
    stepId: "job-1",
    status: "completed",
  });
});

test("allowing workspace changes covers CoNotes tools, like editing a file", async () => {
  const { harness, turnId } = await jobTurn("allow-workspace-changes");
  await harness.wait("turn.ended", (message) => message.turnId === turnId);
  assert.deepEqual(asked(harness, turnId), []);
  assert.equal((await harness.wait("tool.call")).name, "create_job");
});

test("a server tool still waiting when the turn is cancelled answers at once", async () => {
  const harness = await RuntimeHarness.start({
    fake: { scenario: fakeScenarios.slow },
  });
  const chatId = randomUUID();
  const turnId = harness.startTurn(chatId, "fake");
  await harness.wait("session.ready");
  const pending = harness.runtime?.callTool(chatId, "list_jobs", {});
  await harness.wait("tool.call", (message) => message.name === "list_jobs");
  harness.send({ v: 1, type: "turn.cancel", chatId, turnId });
  assert.deepEqual(await pending, {
    text: "The turn was cancelled.",
    isError: true,
  });
});
