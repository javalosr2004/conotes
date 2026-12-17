import type {
  ClientMessage,
  RuntimeChange,
  RuntimeStatus,
  RuntimeSummary,
  RuntimeToServerMessage,
  ServerToRuntimeMessage,
} from "@conotes/protocol";
import type { Subscriber } from "../sync/livePages";
import { RequestError } from "../workspace/requestError";

export interface RuntimeLink {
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
  shared: boolean;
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

type FolderRequest = Extract<ClientMessage, { type: "folders.list" }>;

type FolderAnswer = Extract<RuntimeToServerMessage, { type: "folders.listed" }>;

interface PendingFolders {
  runtimeId: string;
  tab: Subscriber;
  timer: NodeJS.Timeout;
}

const folderAnswerMs = 20_000;

export type SignInRequest = Extract<
  ClientMessage,
  { type: "agent.signIn" | "agent.signInSecret" | "agent.signInCancel" }
>;

export class Runtimes {
  private readonly records = new Map<string, RuntimeRecord>();
  private readonly removed = new Set<string>();
  private readonly folderRequests = new Map<string, PendingFolders>();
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
    const record = known ?? {
      id: runtimeId,
      owner,
      shared: false,
      link,
      status,
      mirrored,
      publicKey,
    };
    Object.assign(record, { owner, link, status, mirrored, publicKey });
    this.records.set(runtimeId, record);
    this.changed(record);
    return record;
  }

  paired(runtime: PairedComputer, owner: Person, workspace: string): void {
    if (this.records.has(runtime.id)) return;
    const status: RuntimeStatus = {
      name: runtime.name,
      local: false,
      folder: `~/CoNotes/${workspace}`,
      permissionDefault: "ask",
      membersUnlimited: false,
      maxTurns: 4,
      agents: [],
    };
    const record = {
      id: runtime.id,
      owner,
      shared: runtime.shared,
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
    this.failFolders(runtimeId, "That computer was removed");
    this.listAgain();
    return record;
  }

  share(userId: string, runtimeId: string, shared: boolean): void {
    const record = this.records.get(runtimeId);
    if (record === undefined) {
      throw new RequestError("not-found", "No such computer");
    }
    if (record.owner.userId !== userId) {
      throw new RequestError(
        "forbidden",
        "Only the computer's owner can share it",
      );
    }
    record.shared = shared;
    this.listAgain();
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
      record.owner.userId === userId || (record.shared && this.isMember(userId))
    );
  }

  update(record: RuntimeRecord, status: RuntimeStatus): void {
    record.status = status;
    this.changed(record);
  }

  disconnect(record: RuntimeRecord, link: RuntimeLink): boolean {
    if (record.link !== link) return false;
    record.link = null;
    this.failFolders(record.id, "That computer went offline");
    if (this.records.get(record.id) !== record) return false;
    this.changed(record);
    return true;
  }

  get(runtimeId: string): RuntimeRecord | null {
    return this.records.get(runtimeId) ?? null;
  }

  online(runtimeId: string): RuntimeRecord | null {
    const record = this.records.get(runtimeId);
    return record?.link == null ? null : record;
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
    if (record.link === null) {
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
    if (record.link === null) {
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

  listFolders(tab: Subscriber, request: FolderRequest): void {
    const record = this.records.get(request.runtimeId);
    if (record === undefined) {
      throw new RequestError("not-found", "No such computer");
    }
    if (record.owner.userId !== tab.userId) {
      throw new RequestError(
        "forbidden",
        "Only the computer's owner can browse its folders",
      );
    }
    if (record.link === null) {
      throw new RequestError("not-found", "That computer is offline");
    }
    clearTimeout(this.folderRequests.get(request.requestId)?.timer);
    const timer = setTimeout(() => {
      this.answerFolders(request.requestId, {
        kind: "failed",
        message: "That computer did not answer",
      });
    }, folderAnswerMs);
    timer.unref();
    this.folderRequests.set(request.requestId, {
      runtimeId: record.id,
      tab,
      timer,
    });
    record.link.send({
      v: 1,
      type: "folders.list",
      requestId: request.requestId,
      request: request.request,
    });
  }

  foldersListed(record: RuntimeRecord, message: FolderAnswer): void {
    if (this.folderRequests.get(message.requestId)?.runtimeId !== record.id) {
      return;
    }
    this.answerFolders(message.requestId, message.answer);
  }

  private failFolders(runtimeId: string, message: string): void {
    for (const [requestId, pending] of this.folderRequests) {
      if (pending.runtimeId === runtimeId) {
        this.answerFolders(requestId, { kind: "failed", message });
      }
    }
  }

  private answerFolders(
    requestId: string,
    answer: FolderAnswer["answer"],
  ): void {
    const pending = this.folderRequests.get(requestId);
    if (pending === undefined) return;
    this.folderRequests.delete(requestId);
    clearTimeout(pending.timer);
    pending.tab.send({ v: 1, type: "folders.listed", requestId, answer });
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
      online: record.link !== null,
      shared: record.shared,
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
