import type { MirrorFeed, MirrorOwner } from "../mirror/mirrorFeed";
import type { AgentContext } from "./agentContext";
import type { RuntimeLink, RuntimeRecord } from "./runtimes";

export class PersonMirrors {
  constructor(
    private readonly context: Pick<
      AgentContext,
      "runtimes" | "chats" | "isMember"
    >,
    private readonly feed: MirrorFeed,
  ) {}

  of(record: RuntimeRecord, person: string | undefined): MirrorOwner | null {
    if (!record.mirrored) return null;
    const ownerId = person ?? record.owner.userId;
    if (!this.mayMirror(record, ownerId)) {
      this.drop({ runtimeId: record.id, ownerId });
      return null;
    }
    return { runtimeId: record.id, ownerId };
  }

  attach(record: RuntimeRecord, link: RuntimeLink, ownerId: string): void {
    const person = ownerId === record.owner.userId ? undefined : ownerId;
    this.feed.attach(
      { runtimeId: record.id, ownerId },
      {
        send: (message) => {
          link.send(
            person === undefined ? message : { ...message, mirror: person },
          );
        },
        drained: () => link.drained(),
      },
    );
  }

  async accessChanged(userId: string): Promise<void> {
    for (const mirror of this.feed.allMirrors()) {
      const record = this.context.runtimes.get(mirror.runtimeId);
      if (mirror.ownerId === userId && record !== null) {
        this.of(record, userId);
      }
    }
    await this.feed.accessChanged(userId);
  }

  unshared(runtimeId: string): void {
    const record = this.context.runtimes.get(runtimeId);
    if (record === null) return;
    for (const mirror of this.feed.allMirrors()) {
      if (mirror.runtimeId === runtimeId) this.of(record, mirror.ownerId);
    }
  }

  private mayMirror(record: RuntimeRecord, userId: string): boolean {
    if (userId === record.owner.userId) return true;
    return (
      record.shared &&
      this.context.isMember(userId) &&
      this.context.chats.onRuntime(record.id, userId).size > 0
    );
  }

  private drop(mirror: MirrorOwner): void {
    this.feed.detachMirror(mirror);
    this.context.runtimes.send(mirror.runtimeId, {
      v: 1,
      type: "mirror.drop",
      mirror: mirror.ownerId,
    });
  }
}
