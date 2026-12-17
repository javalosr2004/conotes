import type { IncomingMessage } from "node:http";
import type { MirrorWrites } from "../mirror/mirrorWrites";
import type { AgentWork } from "./agentWork";
import type { RuntimeConnection } from "./runtimeInbox";
import type { PairedComputer, Person, RuntimeLink } from "./runtimes";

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

  paired(runtime: PairedComputer, owner: Person): void {
    this.agents.runtimes.paired(runtime, owner, this.workspaceName);
  }

  share(userId: string, runtimeId: string, shared: boolean): Promise<void> {
    return this.agents.shareRuntime(userId, runtimeId, shared);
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
