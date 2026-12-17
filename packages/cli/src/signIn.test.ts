import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { sealSecret } from "@conotes/core";
import type { AgentStatus } from "@conotes/protocol";
import { fakeScenarios } from "@conotes/runtime";
import { sendMessage, turnEnded } from "./testing/agentTabs";
import type { Tab } from "./testing/agentTabs";
import {
  member,
  pairComputer,
  runtimeSeen,
  startRemoteTeam,
  teamTab,
} from "./testing/remoteTeam";
import type { RemoteTeam } from "./testing/remoteTeam";

const apiKey = "sk-fake-remote-91c7";
const agents = {
  locked: {
    scenario: fakeScenarios.reply,
    signIn: { key: apiKey, code: "WDJB-MJHT" },
  },
};

function lockedOn(tab: Tab, runtimeId: string): AgentStatus | undefined {
  return runtimeSeen(tab, runtimeId)?.agents.find(
    (agent) => agent.id === "locked",
  );
}

async function everyFile(folder: string): Promise<string> {
  const entries = await readdir(folder, {
    recursive: true,
    withFileTypes: true,
  });
  const texts = await Promise.all(
    entries
      .filter((entry) => entry.isFile())
      .map((entry) =>
        readFile(join(entry.parentPath, entry.name), "latin1").catch(() => ""),
      ),
  );
  return texts.join("\n");
}

function captureOutput(): { text: () => string; stop: () => void } {
  const seen: string[] = [];
  const original = {
    stdout: process.stdout.write.bind(process.stdout),
    stderr: process.stderr.write.bind(process.stderr),
  };
  const keep = (chunk: unknown): boolean => {
    seen.push(String(chunk));
    return true;
  };
  process.stdout.write = keep;
  process.stderr.write = keep;
  return {
    text: () => seen.join(""),
    stop: () => {
      process.stdout.write = original.stdout;
      process.stderr.write = original.stderr;
    },
  };
}

async function chatOn(tab: Tab, runtimeId: string): Promise<string> {
  const chatId = randomUUID();
  tab.send({
    type: "chat.create",
    chatId,
    agent: { runtimeId, agent: "locked" },
  });
  await tab.wait("chat.changed", (message) => message.chat.id === chatId);
  tab.send({ type: "chat.open", chatId });
  await tab.wait("chat.opened", (message) => message.chatId === chatId);
  return chatId;
}

async function refusalOf(tab: Tab, send: () => void): Promise<string> {
  const before = tab.of("error").length;
  send();
  const error = await tab.until(
    () => tab.of("error")[before] ?? null,
    "a refusal",
  );
  return error.message;
}

test("the owner signs a paired computer's agent in from the web; the server only relays ciphertext", async () => {
  const team: RemoteTeam = await startRemoteTeam({ "Plan.md": "# Plan\n" });
  const output = captureOutput();
  try {
    const computer = await pairComputer(team, { agents });
    const runtimeId = computer.connection.runtimeId;
    const ana = await teamTab(team, team.ownerCookie);
    const chatId = await chatOn(ana, runtimeId);
    const turnId = sendMessage(ana, chatId, "Say hello");
    await ana.until(
      () => (lockedOn(ana, runtimeId)?.state === "needs-sign-in" ? true : null),
      "the agent asking for sign-in",
    );
    assert.equal(
      runtimeSeen(ana, runtimeId)?.publicKey,
      computer.connection.publicKey,
    );

    const ben = await member(team, "editor", "Ben");
    const benTab = await teamTab(team, ben.cookie);
    assert.equal(
      await refusalOf(benTab, () => {
        benTab.send({
          type: "agent.signIn",
          runtimeId,
          agent: "locked",
          methodId: "api-key",
        });
      }),
      "Only the computer's owner can sign its agents in",
    );

    ana.send({
      type: "agent.signIn",
      runtimeId,
      agent: "locked",
      methodId: "api-key",
    });
    const requestId = await ana.until(() => {
      const step = lockedOn(ana, runtimeId)?.signIn?.step;
      return step?.kind === "enter" ? step.requestId : null;
    }, "the computer asking for a key");
    const sealed = await sealSecret(
      computer.connection.publicKey,
      runtimeId,
      requestId,
      JSON.stringify({ key: apiKey }),
    );
    ana.send({
      type: "agent.signInSecret",
      runtimeId,
      agent: "locked",
      requestId,
      sealed,
    });
    assert.equal((await turnEnded(ana, chatId, turnId)).status, "finished");
    assert.equal(lockedOn(ana, runtimeId)?.state, "ready");
    assert.equal(lockedOn(ana, runtimeId)?.signIn?.step.kind, "done");

    assert.match(
      await refusalOf(ana, () => {
        ana.send({
          type: "agent.signInSecret",
          runtimeId,
          agent: "locked",
          requestId,
          sealed,
        });
      }),
      /no longer waiting/,
    );

    const kept = await everyFile(join(team.root, "data"));
    for (const secret of [apiKey, sealed.data, sealed.key]) {
      assert.equal(kept.includes(secret), false);
      assert.equal(output.text().includes(secret), false);
    }
  } finally {
    output.stop();
  }
});
