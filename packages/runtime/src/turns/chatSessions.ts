import type { PluginUses } from "@conotes/protocol";

export interface ChatSession {
  agent: string;
  sessionId: string | null;
  where: string;
  notes: string[];
  plugins: readonly PluginUses[];
  toldPlugins: string;
  toldAgentsFiles: Map<string, string>;
}

export class ChatSessions extends Map<string, ChatSession> {
  of(chatId: string): ChatSession {
    const existing = this.get(chatId);
    if (existing !== undefined) return existing;
    const created: ChatSession = {
      agent: "",
      sessionId: null,
      where: "",
      notes: [],
      plugins: [],
      toldPlugins: "",
      toldAgentsFiles: new Map(),
    };
    this.set(chatId, created);
    return created;
  }
}
