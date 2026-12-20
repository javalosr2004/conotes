import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { after, test } from "node:test";
import { AgentHosts } from "./agentHosts";
import { fakeAgentCommand } from "./fake/fakeAgentCommand";
import { fakeScenarios } from "./fake/scenarios";
import { temporaryFolder } from "../testing/runtimeHarness";
import { LearnedOptions } from "./learnedOptions";

test("no agent starts once a computer has disconnected", async () => {
  const asked: string[] = [];
  const hosts = new AgentHosts({
    methods: new Map(),
    commandOf: (agent) => {
      asked.push(agent);
      return null;
    },
    sharedByChats: () => true,
    stopped: () => undefined,
    signInChanged: () => undefined,
    learned: new LearnedOptions(() => Promise.resolve()),
    folder: tmpdir(),
  });
  await hosts.close();
  await assert.rejects(hosts.get("agent"), /has disconnected/);
  await hosts.checkSignIns(["agent"]);
  assert.deepEqual(asked, []);
});

async function hostsFor(
  shared: boolean,
  idleMs?: number,
): Promise<{ hosts: AgentHosts; stopped: unknown[] }> {
  const stopped: unknown[] = [];
  const state = await temporaryFolder("conotes-hosts-");
  const hosts = new AgentHosts({
    methods: new Map(),
    commandOf: () => fakeAgentCommand({ scenario: fakeScenarios.reply }, state),
    sharedByChats: () => shared,
    stopped: (which) => stopped.push(which),
    signInChanged: () => undefined,
    learned: new LearnedOptions(() => Promise.resolve()),
    folder: tmpdir(),
    ...(idleMs === undefined ? {} : { idleMs }),
  });
  after(() => hosts.close());
  return { hosts, stopped };
}

test("an agent that could mix chats up gets a process for each chat", async () => {
  const { hosts, stopped } = await hostsFor(false);
  const [a, again, b] = await Promise.all([
    hosts.get("agent", "a"),
    hosts.get("agent", "a"),
    hosts.get("agent", "b"),
  ]);
  assert.equal(a, again);
  assert.notEqual(a, b);
  hosts.chatDeleted("a");
  await a.stopped;
  assert.deepEqual(stopped, [{ agent: "agent", chatId: "a" }]);
  assert.equal(hosts.running("agent", "a"), undefined);
  assert.equal(await hosts.running("agent", "b"), b);
  await hosts.stop("agent");
  await b.stopped;
});

test("a chat's own process closes once it is idle, never during a turn", async () => {
  const { hosts } = await hostsFor(false, 50);
  const first = await hosts.get("agent", "a");
  hosts.turnEnded("agent", "a");
  assert.equal(await hosts.get("agent", "a"), first);
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(await hosts.running("agent", "a"), first);
  hosts.turnEnded("agent", "a");
  await first.stopped;
  assert.equal(hosts.running("agent", "a"), undefined);
});

test("an agent that keeps chats apart runs once for all of them", async () => {
  const { hosts, stopped } = await hostsFor(true, 50);
  const a = await hosts.get("agent", "a");
  assert.equal(await hosts.get("agent", "b"), a);
  hosts.turnEnded("agent", "a");
  hosts.chatDeleted("a");
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(await hosts.running("agent", "b"), a);
  assert.deepEqual(stopped, []);
});
