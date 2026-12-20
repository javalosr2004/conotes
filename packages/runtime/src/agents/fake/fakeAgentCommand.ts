import { fileURLToPath } from "node:url";
import type { AgentCommand, CatalogAgent, SessionMeta } from "../catalog";
import type { Scenario } from "./scenario";
import type { FakeChoices } from "./fakeChoices";
import type { FakeSignIn } from "./fakeSignIn";

export const scenarioEnv = "CONOTES_FAKE_AGENT_SCENARIO";
export const byPromptEnv = "CONOTES_FAKE_AGENT_BY_PROMPT";
export const stateDirEnv = "CONOTES_FAKE_AGENT_STATE";
export const directWritesEnv = "CONOTES_FAKE_AGENT_DIRECT_WRITES";
export const noHttpMcpEnv = "CONOTES_FAKE_AGENT_NO_HTTP_MCP";
export const claudeCodeEnv = "CONOTES_FAKE_AGENT_CLAUDE_CODE";
export const signInEnv = "CONOTES_FAKE_AGENT_SIGN_IN";
export const modesEnv = "CONOTES_FAKE_AGENT_MODES";
export const noExtraFoldersEnv = "CONOTES_FAKE_AGENT_NO_EXTRA_FOLDERS";
export const reportsSignInEnv = "CONOTES_FAKE_AGENT_REPORTS_SIGN_IN";
export const choicesEnv = "CONOTES_FAKE_AGENT_CHOICES";

export interface FakeAgent {
  scenario: Scenario;
  byPrompt?: Record<string, Scenario>;
  directWrites?: boolean;
  mcpOverHttp?: boolean;
  claudeCode?: boolean;
  extraFolders?: boolean;
  signIn?: FakeSignIn;
  modes?: { current: string; available: string[] };
  choices?: FakeChoices;
  askingMode?: string;
  sessionMetaForOthers?: SessionMeta;
  reportsSignIn?: boolean;
  catalog?: Partial<
    Pick<
      CatalogAgent,
      "name" | "finds" | "adapter" | "install" | "signInCommand"
    >
  >;
}

export function fakeAgentCommand(
  agent: FakeAgent,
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
      [scenarioEnv]: JSON.stringify(agent.scenario),
      ...(agent.byPrompt === undefined
        ? {}
        : { [byPromptEnv]: JSON.stringify(agent.byPrompt) }),
      ...(stateDir === undefined ? {} : { [stateDirEnv]: stateDir }),
      ...(agent.directWrites === true ? { [directWritesEnv]: "1" } : {}),
      ...(agent.mcpOverHttp === false ? { [noHttpMcpEnv]: "1" } : {}),
      ...(agent.claudeCode === true ? { [claudeCodeEnv]: "1" } : {}),
      ...(agent.extraFolders === false ? { [noExtraFoldersEnv]: "1" } : {}),
      ...(agent.reportsSignIn === true ? { [reportsSignInEnv]: "1" } : {}),
      ...(agent.signIn === undefined
        ? {}
        : { [signInEnv]: JSON.stringify(agent.signIn) }),
      ...(agent.modes === undefined
        ? {}
        : { [modesEnv]: JSON.stringify(agent.modes) }),
      ...(agent.choices === undefined
        ? {}
        : { [choicesEnv]: JSON.stringify(agent.choices) }),
    },
  };
}

export function fakeCatalog(
  agents: Record<string, FakeAgent>,
  stateDir: string,
): CatalogAgent[] {
  return Object.entries(agents).map(([id, agent]) => ({
    id,
    name: `Fake ${id}`,
    finds: process.execPath,
    sharedByChats: true,
    launch: () => fakeAgentCommand(agent, stateDir),
    ...(agent.reportsSignIn === true ? { reportsSignIn: true } : {}),
    ...agent.catalog,
    ...(agent.askingMode === undefined ? {} : { askingMode: agent.askingMode }),
    ...(agent.sessionMetaForOthers === undefined
      ? {}
      : { sessionMetaForOthers: agent.sessionMetaForOthers }),
  }));
}
