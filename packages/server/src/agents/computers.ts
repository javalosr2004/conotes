import type { IncomingMessage } from "node:http";
import type { MirrorOwner } from "../mirror/mirrorFeed";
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

  mirrorOf(runtimeId: string, person: string | undefined): MirrorOwner | null {
    return this.agents.mirrorOf(runtimeId, person);
  }

  async upload(
    mirror: MirrorOwner,
    request: IncomingMessage,
    parts: readonly string[],
  ): Promise<void> {
    await this.mirrors.upload(mirror, parts, request, (path) =>
      this.agents.mirrorWriteRoleAt(mirror, path),
    );
  }
}
