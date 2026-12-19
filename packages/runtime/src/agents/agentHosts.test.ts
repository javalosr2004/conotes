import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { AgentHosts } from "./agentHosts";
import { LearnedOptions } from "./learnedOptions";

test("no agent starts once a computer has disconnected", async () => {
  const asked: string[] = [];
  const hosts = new AgentHosts({
    methods: new Map(),
    commandOf: (agent) => {
      asked.push(agent);
      return null;
    },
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
