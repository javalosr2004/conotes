import type { AgentHost, OpenedSession } from "./agentHost";
import type { CatalogAgent } from "./catalog";
import { choicesOf } from "./agentStates";

export interface ModeChoice {
  ids: string[];
  configId: string | null;
}

export type AskingMode =
  | { kind: "none" }
  | { kind: "refused" }
  | { kind: "set"; modeId: string; configId: string | null };

export function modeChoiceOf(session: OpenedSession): ModeChoice | null {
  const option = session.configOptions.find((item) => item.category === "mode");
  if (option !== undefined) {
    return {
      ids: choicesOf(option).map((choice) => choice.id),
      configId: option.id,
    };
  }
  if (session.modes === null) return null;
  return {
    ids: session.modes.availableModes.map((mode) => mode.id),
    configId: null,
  };
}

export function askingModeOf(
  choice: ModeChoice | null,
  askingMode: string | undefined,
): AskingMode {
  if (askingMode === undefined) return { kind: "refused" };
  if (choice === null) return { kind: "none" };
  if (!choice.ids.includes(askingMode)) return { kind: "refused" };
  return { kind: "set", modeId: askingMode, configId: choice.configId };
}

export async function holdToAsking(
  host: Pick<AgentHost, "configure" | "setMode">,
  sessionId: string,
  choice: ModeChoice | null,
  agent: CatalogAgent | undefined,
): Promise<void> {
  const asking = askingModeOf(choice, agent?.askingMode);
  if (asking.kind === "none") return;
  if (asking.kind === "refused") {
    throw new Error(
      `${agent?.name ?? "This agent"} cannot be held to asking before it acts, so it cannot run for other people on this computer`,
    );
  }
  if (asking.configId === null) await host.setMode(sessionId, asking.modeId);
  else await host.configure(sessionId, asking.configId, asking.modeId);
}
