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
    return this.mayMirror(record, ownerId)
      ? { runtimeId: record.id, ownerId }
      : null;
  }

  reconcile(record: RuntimeRecord, person: string): void {
    if (record.mirrored && this.of(record, person) === null) {
      this.drop({ runtimeId: record.id, ownerId: person });
    }
  }

  reconcileWhere(match: (mirror: MirrorOwner) => boolean): void {
    for (const mirror of this.feed.allMirrors()) {
      const record = this.context.runtimes.get(mirror.runtimeId);
      if (record !== null && match(mirror)) {
        this.reconcile(record, mirror.ownerId);
      }
    }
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
    this.reconcileWhere((mirror) => mirror.ownerId === userId);
    await this.feed.accessChanged(userId);
  }

  private mayMirror(record: RuntimeRecord, userId: string): boolean {
    if (userId === record.owner.userId) return true;
    return (
      record.status.shared &&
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
