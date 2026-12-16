import { Readable, Writable } from "node:stream";
import { ndJsonStream } from "@agentclientprotocol/sdk";
import { fakeAgent } from "./fakeAgent";
import { directWritesEnv, scenarioEnv, stateDirEnv } from "./fakeAgentCommand";
import { scenarioSchema } from "./scenario";
import { fakeScenarios } from "./scenarios";

const named = Object.entries(fakeScenarios).find(
  ([name]) => name === process.argv[2],
)?.[1];
const scenario =
  named ??
  scenarioSchema.parse(
    JSON.parse(process.env[scenarioEnv] ?? '{ "steps": [] }'),
  );
const connection = fakeAgent({
  scenario,
  stateDir: process.env[stateDirEnv],
  directWrites: process.env[directWritesEnv] === "1",
}).connect(
  ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)),
);
await connection.closed;
