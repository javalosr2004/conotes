import type { McpServer } from "@agentclientprotocol/sdk";
import type { AgentChoice } from "@conotes/protocol";
import type {
  AgentHost,
  OpenedSession,
  SessionFolders,
} from "../agents/agentHost";
import type { SessionMeta } from "../agents/catalog";
import { optionsOf } from "../agents/agentStates";
import type { AgentOptions } from "../agents/agentStates";
import type { TurnRun } from "./turnRun";

export async function openSession(
  host: AgentHost,
  resume: string | null,
  turn: TurnRun,
  tools: () => McpServer[],
  meta: SessionMeta,
  folders: { where: SessionFolders; moved: boolean },
): Promise<OpenedSession & { resumed: boolean }> {
  if (resume !== null) {
    if (host.hasSession(resume) && !folders.moved) {
      host.attach(resume, turn.handler());
      return {
        sessionId: resume,
        configOptions: [],
        modes: null,
        resumed: true,
      };
    }
    if (host.canLoad) {
      const loaded = await host
        .loadSession(resume, folders.where, turn.handler(), tools(), meta)
        .catch(() => null);
      if (loaded !== null) return { ...loaded, resumed: true };
    }
  }
  const opened = await host.newSession(
    folders.where,
    turn.handler(),
    tools(),
    meta,
  );
  return { ...opened, resumed: false };
}

export async function configureSession(
  host: AgentHost,
  session: OpenedSession,
  agent: AgentChoice,
  learned: (options: AgentOptions) => void,
): Promise<void> {
  if (session.configOptions.length === 0) return;
  learned(optionsOf(session.configOptions));
  const choose = async (category: string, value: string | undefined) => {
    const option = session.configOptions.find(
      (item) => item.category === category,
    );
    if (value === undefined || option === undefined) return;
    if (option.currentValue === value) return;
    await host.configure(session.sessionId, option.id, value);
  };
  await choose("model", agent.model);
  await choose("thought_level", agent.effort);
}
