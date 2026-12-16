import { fileURLToPath } from "node:url";
import type { AgentCommand, CatalogAgent } from "../catalog";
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

export interface FakeAgent {
  scenario: Scenario;
  directWrites?: boolean;
}

export function fakeCatalog(
  agents: Record<string, FakeAgent>,
  stateDir: string,
): CatalogAgent[] {
  return Object.entries(agents).map(([id, agent]) => ({
    id,
    name: `Fake ${id}`,
    finds: process.execPath,
    launch: () =>
      fakeAgentCommand(agent.scenario, stateDir, agent.directWrites ?? false),
  }));
}
