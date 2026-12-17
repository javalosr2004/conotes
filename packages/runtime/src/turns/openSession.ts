import type { McpServer } from "@agentclientprotocol/sdk";
import type { AgentHost, OpenedSession } from "../agents/agentHost";
import type { TurnRun } from "./turnRun";

export async function openSession(
  host: AgentHost,
  resume: string | null,
  turn: TurnRun,
  tools: () => McpServer[],
): Promise<OpenedSession & { resumed: boolean }> {
  if (resume !== null) {
    if (host.hasSession(resume)) {
      host.attach(resume, turn.handler());
      return { sessionId: resume, configOptions: [], resumed: true };
    }
    if (host.canLoad) {
      const loaded = await host
        .loadSession(resume, turn.folder, turn.handler(), tools())
        .catch(() => null);
      if (loaded !== null) return { ...loaded, resumed: true };
    }
  }
  const opened = await host.newSession(turn.folder, turn.handler(), tools());
  return { ...opened, resumed: false };
}
