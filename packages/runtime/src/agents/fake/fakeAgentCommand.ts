import { fileURLToPath } from "node:url";
import type { Scenario } from "./scenario";

export const scenarioEnv = "CONOTES_FAKE_AGENT_SCENARIO";
export const stateDirEnv = "CONOTES_FAKE_AGENT_STATE";

export interface AgentCommand {
  command: string;
  args: string[];
  env: Record<string, string>;
}

export function fakeAgentCommand(
  scenario: Scenario,
  stateDir?: string,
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
    },
  };
}
