import { changesFromServer } from "@conotes/protocol";
import type {
  ClientMessage,
  RuntimeChange,
  RuntimeStatus,
  RuntimeSummary,
  ServerToRuntimeMessage,
} from "@conotes/protocol";
import type { Subscriber } from "../sync/livePages";
import { RequestError } from "../workspace/requestError";

export interface RuntimeLink {
  mirrorOnly?: boolean;
  send: (message: ServerToRuntimeMessage) => void;
  drained: () => Promise<void>;
}

export interface Person {
  userId: string;
  name: string;
}

export interface RuntimeRecord {
  id: string;
  owner: Person;
  link: RuntimeLink | null;
  status: RuntimeStatus;
  mirrored: boolean;
  publicKey: string;
}

export interface PairedComputer {
  id: string;
  name: string;
  publicKey: string;
  shared: boolean;
}

export type SignInRequest = Extract<
  ClientMessage,
  { type: "agent.signIn" | "agent.signInSecret" | "agent.signInCancel" }
>;

function runsAgents({ link }: RuntimeRecord): boolean {
  return link !== null && link.mirrorOnly !== true;
}

export class Runtimes {
  private readonly records = new Map<string, RuntimeRecord>();
  private readonly removed = new Set<string>();
  private complete = false;

  constructor(
    private readonly tabs: () => Iterable<Subscriber>,
    private readonly isMember: (userId: string) => boolean,
    private readonly working: (runtimeId: string) => number,
  ) {}

  hello(
    runtimeId: string,
    owner: Person,
    link: RuntimeLink,
    status: RuntimeStatus,
    mirrored: boolean,
    publicKey: string,
  ): RuntimeRecord | null {
    const known = this.records.get(runtimeId);
    if (known === undefined ? mirrored : known.owner.userId !== owner.userId) {
      return null;
    }
    const wasShared = known?.status.shared ?? false;
    const record = known ?? {
      id: runtimeId,
      owner,
      link,
      status,
      mirrored,
      publicKey,
    };
    Object.assign(record, { owner, link, status, mirrored, publicKey });
    this.records.set(runtimeId, record);
    this.changedFrom(record, wasShared);
    return record;
  }

  paired(runtime: PairedComputer, owner: Person, workspace: string): void {
    const known = this.records.get(runtime.id);
    if (known !== undefined) {
      this.update(known, {
        ...known.status,
        name: runtime.name,
        permissionDefault: "ask",
        membersUnlimited: false,
        shared: false,
      });
      return;
    }
    const status: RuntimeStatus = {
      name: runtime.name,
      local: false,
      folder: `~/CoNotes/${workspace}`,
      permissionDefault: "ask",
      agentHandoffs: 10,
      membersUnlimited: false,
      shared: runtime.shared,
      maxTurns: 4,
      agents: [],
    };
    const record = {
      id: runtime.id,
      owner,
      link: null,
      status,
      mirrored: true,
      publicKey: runtime.publicKey,
    };
    this.records.set(runtime.id, record);
    this.changed(record);
  }

  listed(
    computers:
      readonly { runtime: PairedComputer; owner: Person }[] | undefined,
    workspace: string,
  ): void {
    if (computers === undefined) return;
    for (const { runtime, owner } of computers) {
      this.paired(runtime, owner, workspace);
    }
    this.complete = true;
  }

  forget(runtimeId: string): RuntimeRecord | null {
    const record = this.records.get(runtimeId);
    if (record === undefined) return null;
    this.records.delete(runtimeId);
    this.removed.add(runtimeId);
    record.link = null;
    this.listAgain();
    return record;
  }

  unusableReason(runtimeId: string, userId: string): string | null {
    const record = this.records.get(runtimeId);
    if (record === undefined) {
      return this.complete || this.removed.has(runtimeId)
        ? "That computer was removed"
        : null;
    }
    return this.usableBy(record, userId)
      ? null
      : "Its owner stopped sharing that computer";
  }

  usableBy(record: RuntimeRecord, userId: string): boolean {
    return (
      record.owner.userId === userId ||
      (record.status.shared && this.isMember(userId))
    );
  }

  update(record: RuntimeRecord, status: RuntimeStatus): void {
    const wasShared = record.status.shared;
    record.status = status;
    this.changedFrom(record, wasShared);
  }

  private changedFrom(record: RuntimeRecord, wasShared: boolean): void {
    if (record.status.shared === wasShared) this.changed(record);
    else this.listAgain();
  }

  disconnect(record: RuntimeRecord, link: RuntimeLink): boolean {
    if (record.link !== link) return false;
    record.link = null;
    if (this.records.get(record.id) !== record) return false;
    this.changed(record);
    return true;
  }

  get(runtimeId: string): RuntimeRecord | null {
    return this.records.get(runtimeId) ?? null;
  }

  online(runtimeId: string): RuntimeRecord | null {
    const record = this.records.get(runtimeId);
    return record !== undefined && runsAgents(record) ? record : null;
  }

  send(runtimeId: string, message: ServerToRuntimeMessage): boolean {
    const link = this.records.get(runtimeId)?.link;
    if (link == null) return false;
    link.send(message);
    return true;
  }

  sendLocal(message: ServerToRuntimeMessage): void {
    for (const record of this.records.values()) {
      if (!record.mirrored) record.link?.send(message);
    }
  }

  summaries(userId: string): RuntimeSummary[] {
    return [...this.records.values()].flatMap((record) =>
      this.usableBy(record, userId) ? [this.summary(record)] : [],
    );
  }

  mayUse(userId: string, runtimeId: string): RuntimeRecord {
    const record = this.records.get(runtimeId);
    if (record === undefined) {
      throw new RequestError("not-found", "No such computer");
    }
    if (!this.usableBy(record, userId)) {
      throw new RequestError(
        "forbidden",
        "Only the computer's owner can use its agents",
      );
    }
    return record;
  }

  configure(userId: string, runtimeId: string, change: RuntimeChange): void {
    const record = this.records.get(runtimeId);
    if (record === undefined) {
      throw new RequestError("not-found", "No such computer");
    }
    if (record.owner.userId !== userId) {
      throw new RequestError(
        "forbidden",
        "Only the computer's owner can change it",
      );
    }
    if (record.mirrored && !changesFromServer.includes(change.kind)) {
      throw new RequestError(
        "forbidden",
        "Change this in CoNotes on that computer",
      );
    }
    if (record.link === null || !runsAgents(record)) {
      throw new RequestError("not-found", "That computer is offline");
    }
    record.link.send({ v: 1, type: "runtime.configure", change });
  }

  signIn(userId: string, request: SignInRequest): void {
    const record = this.records.get(request.runtimeId);
    if (record === undefined) {
      throw new RequestError("not-found", "No such computer");
    }
    if (record.owner.userId !== userId) {
      throw new RequestError(
        "forbidden",
        "Only the computer's owner can sign its agents in",
      );
    }
    if (record.link === null || !runsAgents(record)) {
      throw new RequestError("not-found", "That computer is offline");
    }
    const agent = record.status.agents.find(
      (item) => item.id === request.agent,
    );
    if (agent === undefined) {
      throw new RequestError(
        "not-found",
        `That computer has no agent ${request.agent}`,
      );
    }
    switch (request.type) {
      case "agent.signIn":
        if (
          agent.signInMethods?.some(
            (method) => method.id === request.methodId,
          ) !== true
        ) {
          throw new RequestError(
            "not-found",
            `${agent.name} does not offer that sign-in`,
          );
        }
        record.link.send({
          v: 1,
          type: "agent.signIn",
          agent: agent.id,
          methodId: request.methodId,
        });
        return;
      case "agent.signInSecret": {
        const step = agent.signIn?.step;
        if (step?.kind !== "enter" || step.requestId !== request.requestId) {
          throw new RequestError(
            "not-found",
            "That sign-in is no longer waiting for this",
          );
        }
        record.link.send({
          v: 1,
          type: "agent.signInSecret",
          agent: agent.id,
          requestId: request.requestId,
          sealed: request.sealed,
        });
        return;
      }
      case "agent.signInCancel":
        record.link.send({ v: 1, type: "agent.signInCancel", agent: agent.id });
        return;
    }
  }

  workingChanged(runtimeId: string): void {
    const record = this.records.get(runtimeId);
    if (record !== undefined) this.changed(record);
  }

  private summary(record: RuntimeRecord): RuntimeSummary {
    return {
      ...record.status,
      id: record.id,
      owner: record.owner.userId,
      online: runsAgents(record),
      working: this.working(record.id),
      publicKey: record.publicKey,
    };
  }

  private changed(record: RuntimeRecord): void {
    const runtime = this.summary(record);
    for (const tab of this.tabs()) {
      if (this.usableBy(record, tab.userId)) {
        tab.send({ v: 1, type: "runtime.changed", runtime });
      }
    }
  }

  private listAgain(): void {
    for (const tab of this.tabs()) {
      tab.send({
        v: 1,
        type: "runtimes.listed",
        runtimes: this.summaries(tab.userId),
      });
    }
  }
}
