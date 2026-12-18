import { Readable, Writable } from "node:stream";
import { ndJsonStream } from "@agentclientprotocol/sdk";
import { z } from "zod";
import { fakeAgent } from "./fakeAgent";
import {
  byPromptEnv,
  choicesEnv,
  claudeCodeEnv,
  directWritesEnv,
  modesEnv,
  noExtraFoldersEnv,
  noHttpMcpEnv,
  reportsSignInEnv,
  scenarioEnv,
  signInEnv,
  stateDirEnv,
} from "./fakeAgentCommand";
import { fakeChoicesSchema } from "./fakeChoices";
import { fakeSignInSchema } from "./fakeSignIn";
import { scenarioSchema } from "./scenario";
import { fakeScenarios } from "./scenarios";

const named = Object.entries(fakeScenarios).find(
  ([name]) => name === process.argv[2],
)?.[1];
const fallback =
  named ??
  scenarioSchema.parse(
    JSON.parse(process.env[scenarioEnv] ?? '{ "steps": [] }'),
  );
const byPrompt = Object.entries(
  z
    .record(z.string(), scenarioSchema)
    .parse(JSON.parse(process.env[byPromptEnv] ?? "{}")),
);
const connection = fakeAgent({
  scenarioFor: (prompt) =>
    byPrompt.find(([wanted]) => prompt.includes(wanted))?.[1] ?? fallback,
  stateDir: process.env[stateDirEnv],
  directWrites: process.env[directWritesEnv] === "1",
  mcpOverHttp: process.env[noHttpMcpEnv] !== "1",
  claudeCode: process.env[claudeCodeEnv] === "1",
  extraFolders: process.env[noExtraFoldersEnv] !== "1",
  reportsSignIn: process.env[reportsSignInEnv] === "1",
  ...(process.env[modesEnv] === undefined
    ? {}
    : {
        modes: z
          .object({ current: z.string(), available: z.array(z.string()) })
          .parse(JSON.parse(process.env[modesEnv])),
      }),
  ...(process.env[choicesEnv] === undefined
    ? {}
    : {
        choices: fakeChoicesSchema.parse(JSON.parse(process.env[choicesEnv])),
      }),
  ...(process.env[signInEnv] === undefined
    ? {}
    : { signIn: fakeSignInSchema.parse(JSON.parse(process.env[signInEnv])) }),
}).connect(
  ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)),
);
await connection.closed;
