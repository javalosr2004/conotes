import { fileURLToPath } from "node:url";
import type { AgentCommand } from "../catalog";
import type { Scenario } from "./scenario";

export const scenarioEnv = "CONOTES_FAKE_AGENT_SCENARIO";
export const stateDirEnv = "CONOTES_FAKE_AGENT_STATE";
export const directWritesEnv = "CONOTES_FAKE_AGENT_DIRECT_WRITES";

export function fakeAgentCommand(
  scenario: Scenario,
  stateDir?: string,
  directWrites = false,
): AgentCommand {
  return {
    command: process.execPath,
    args: [
      "--import",
      import.meta.resolve("tsx"),
      fileURLToPath(new URL("./fakeAgentProcess.ts", import.meta.url)),
    ],
    env: {
      [scenarioEnv]: JSON.stringify(scenario),
      ...(stateDir === undefined ? {} : { [stateDirEnv]: stateDir }),
      ...(directWrites ? { [directWritesEnv]: "1" } : {}),
    },
  };
}
