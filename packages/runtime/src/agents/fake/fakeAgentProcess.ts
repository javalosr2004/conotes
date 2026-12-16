import { Readable, Writable } from "node:stream";
import { ndJsonStream } from "@agentclientprotocol/sdk";
import { fakeAgent } from "./fakeAgent";
import { scenarioEnv, stateDirEnv } from "./fakeAgentCommand";
import { scenarioSchema } from "./scenario";

const scenario = scenarioSchema.parse(
  JSON.parse(process.env[scenarioEnv] ?? '{ "steps": [] }'),
);
const connection = fakeAgent({
  scenario,
  stateDir: process.env[stateDirEnv],
}).connect(
  ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)),
);
await connection.closed;
