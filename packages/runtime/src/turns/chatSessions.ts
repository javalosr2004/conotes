export interface ChatSession {
  agent: string;
  sessionId: string | null;
  where: string;
  notes: string[];
}

export class ChatSessions extends Map<string, ChatSession> {
  of(chatId: string): ChatSession {
    const existing = this.get(chatId);
    if (existing !== undefined) return existing;
    const created = { agent: "", sessionId: null, where: "", notes: [] };
    this.set(chatId, created);
    return created;
  }
}
