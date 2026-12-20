import type { DatabaseSync } from "node:sqlite";
import type { ServerRules } from "@conotes/protocol";

export class Rules {
  constructor(private readonly db: DatabaseSync) {}

  current(): ServerRules {
    const allowed = this.db
      .prepare("SELECT 1 FROM server_rules WHERE remote_agents = 1")
      .get();
    return { remoteAgents: allowed !== undefined };
  }

  set({ remoteAgents }: ServerRules): void {
    this.db
      .prepare("UPDATE server_rules SET remote_agents = ?")
      .run(remoteAgents ? 1 : 0);
  }
}
