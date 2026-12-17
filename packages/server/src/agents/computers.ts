import type { IncomingMessage } from "node:http";
import type { MirrorWrites } from "../mirror/mirrorWrites";
import type { AgentWork } from "./agentWork";
import type { RuntimeConnection } from "./runtimeInbox";
import type { Person, RuntimeLink } from "./runtimes";

export class Computers {
  constructor(
    private readonly agents: AgentWork,
    private readonly mirrors: MirrorWrites,
    private readonly workspaceName: string,
  ) {}

  attach(
    owner: Person,
    link: RuntimeLink,
    mirrored: boolean,
  ): RuntimeConnection {
    return this.agents.attach(owner, link, mirrored);
  }

  paired(runtimeId: string, name: string, owner: Person): void {
    this.agents.runtimes.paired(runtimeId, name, owner, this.workspaceName);
  }

  forget(runtimeId: string): Promise<void> {
    return this.agents.forgetRuntime(runtimeId);
  }

  async upload(
    runtimeId: string,
    request: IncomingMessage,
    parts: readonly string[],
  ): Promise<void> {
    const ownerId = this.agents.runtimes.get(runtimeId)?.owner.userId ?? "";
    await this.mirrors.upload({ runtimeId, ownerId }, parts, request);
  }
}
