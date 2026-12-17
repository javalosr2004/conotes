import { randomUUID } from "node:crypto";
import { atLeast } from "@conotes/core";
import type {
  AgentChoice,
  ClientMessage,
  JobFile,
  JobView,
  Role,
  ServerMessage,
  TurnTrigger,
} from "@conotes/protocol";
import { RateLimit } from "../accounts/rateLimit";
import type { ChatBook } from "../chats/chatBook";
import { now } from "../chats/chatBook";
import type { StateFiles } from "../disk/stateFiles";
import { readOrCreateKey } from "./workspaceKey";
import type { Subscriber } from "../sync/livePages";
import { RequestError } from "../workspace/requestError";
import type { Clock } from "./clock";
import type { JobPlan } from "./jobTools";
import { hookToken, newHookNonce, sameToken } from "./hookToken";
import { foldedName, jobFileText, jobPath, readJobFiles } from "./jobFiles";
import {
  checkSchedule,
  coveredUntil,
  isBusy,
  lastScheduled,
  nextSlot,
  waitingRuns,
} from "./jobSchedule";

export type JobRequest = Extract<ClientMessage, { type: `job.${string}` }>;

export type HookResult = "queued" | "not-found" | "paused" | "busy";

export interface JobsContext {
  state: StateFiles;
  clock: Clock;
  workspaceId: string;
  chats: ChatBook;
  tabs: () => Iterable<Subscriber>;
  isMember: (userId: string) => boolean;
  workspaceRole: (userId: string) => Role;
  mayUse: (userId: string, runtimeId: string) => void;
  createChat: (
    chatId: string,
    owner: string,
    agent: AgentChoice,
    title: string,
  ) => Promise<void>;
  queue: (
    chatId: string,
    turnId: string,
    startedBy: string,
    trigger: TurnTrigger,
  ) => Promise<void>;
}

interface Job {
  file: JobFile;
  nextAt: number | null;
}

const waitingRunsPerJob = 10;
const jobsPerMember = 50;

export function isJobRequest(message: ClientMessage): message is JobRequest {
  return message.type.startsWith("job.");
}

export class Jobs {
  private readonly jobs = new Map<string, Job>();
  private readonly hooks: RateLimit;
  private key = "";
  private work: Promise<unknown> = Promise.resolve();
  private stopSleeping: (() => void) | null = null;
  private closed = false;

  constructor(private readonly context: JobsContext) {
    this.hooks = new RateLimit(30, 60_000, context.clock.now);
  }

  async load(): Promise<void> {
    this.key = await readOrCreateKey(this.context.state);
    for (const file of await readJobFiles(this.context.state)) {
      if (!this.context.chats.has(file.chatId)) {
        await this.context.state.remove(jobPath(file.name));
        continue;
      }
      const chat = await this.context.chats.state(file.chatId);
      const from = lastScheduled(chat, file.id);
      this.jobs.set(file.id, { file, nextAt: nextSlot(file, from) });
    }
    await this.inOrder(() => this.runDue());
  }

  joined(listener: Subscriber): void {
    listener.send({
      v: 1,
      type: "jobs.listed",
      jobs: this.owned(listener.userId).map((job) => this.view(job)),
    });
  }

  handle(listener: Subscriber, message: JobRequest): Promise<void> {
    return this.inOrder(() => this.answer(listener.userId, message));
  }

  act(
    userId: string,
    decide: (own: readonly JobFile[]) => JobPlan,
    hops = 0,
  ): Promise<JobView[]> {
    return this.inOrder(async () => {
      this.mayHaveJobs(userId);
      const plan = decide(this.owned(userId).map((job) => job.file));
      if (plan.manages) this.mayManage(userId);
      for (const request of plan.requests) {
        await this.answer(userId, request, hops);
      }
      if (plan.jobId === null) {
        return this.owned(userId).map((job) => this.view(job));
      }
      const changed = this.jobs.get(plan.jobId);
      return changed === undefined ? [] : [this.view(changed)];
    });
  }

  hook(jobId: string, token: string, payload: string): Promise<HookResult> {
    return this.inOrder(async () => {
      const job = this.jobs.get(jobId);
      const nonce = job?.file.webhook ?? null;
      if (
        job === undefined ||
        nonce === null ||
        !sameToken(this.tokenOf(job.file.id, nonce), token) ||
        !this.context.isMember(job.file.owner)
      ) {
        return "not-found";
      }
      if (job.file.paused) return "paused";
      const chat = await this.context.chats.state(job.file.chatId);
      if (
        waitingRuns(chat) >= waitingRunsPerJob ||
        !this.hooks.allow(job.file.id)
      ) {
        return "busy";
      }
      await this.run(job, randomUUID(), {
        kind: "webhook",
        ...this.runOf(job),
        payload,
      });
      return "queued";
    });
  }

  chatDeleted(chatId: string): Promise<void> {
    return this.inOrder(async () => {
      for (const job of [...this.jobs.values()]) {
        if (job.file.chatId === chatId) await this.remove(job);
      }
    });
  }

  close(): void {
    this.closed = true;
    this.stopSleeping?.();
  }

  private async answer(
    userId: string,
    message: JobRequest,
    hops = 0,
  ): Promise<void> {
    if (message.type === "job.create") {
      await this.create(userId, message, hops);
      return;
    }
    const job = this.jobs.get(message.jobId);
    if (job?.file.owner !== userId) {
      throw new RequestError("not-found", "No such job");
    }
    switch (message.type) {
      case "job.edit":
        await this.edit(job, message);
        return;
      case "job.pause":
        if (!message.paused) this.mayManage(userId);
        await this.save(job, {
          ...job.file,
          paused: message.paused,
          since:
            job.file.paused && !message.paused ? this.now() : job.file.since,
        });
        return;
      case "job.webhook":
        if (message.enabled) this.mayManage(userId);
        await this.save(job, {
          ...job.file,
          webhook: message.enabled ? newHookNonce() : null,
        });
        return;
      case "job.runNow":
        this.mayManage(userId);
        await this.run(job, message.turnId, {
          kind: "job",
          ...this.runOf(job, Math.max(hops, job.file.hops ?? 0)),
          scheduledFor: null,
        });
        return;
      case "job.delete":
        await this.remove(job);
        return;
    }
  }

  private async create(
    userId: string,
    message: Extract<JobRequest, { type: "job.create" }>,
    hops: number,
  ): Promise<void> {
    const known = this.jobs.get(message.jobId);
    if (known !== undefined) {
      if (known.file.owner !== userId) {
        throw new RequestError("not-found", "No such job");
      }
      return;
    }
    this.mayManage(userId);
    this.context.mayUse(userId, message.agent.runtimeId);
    if (this.owned(userId).length >= jobsPerMember) {
      throw new RequestError(
        "forbidden",
        `You already have ${String(jobsPerMember)} jobs in this workspace, the most allowed. Delete one to add another`,
      );
    }
    checkSchedule(message.schedule);
    this.checkName(message.name, null);
    if (this.context.chats.has(message.chatId)) {
      throw new RequestError("bad-message", "That chat already exists");
    }
    await this.context.createChat(
      message.chatId,
      userId,
      message.agent,
      message.name,
    );
    const file: JobFile = {
      id: message.jobId,
      name: message.name,
      owner: userId,
      chatId: message.chatId,
      prompt: message.prompt,
      schedule: message.schedule,
      paused: false,
      webhook: null,
      since: this.now(),
      ...(hops > 0 ? { hops } : {}),
    };
    const job: Job = { file, nextAt: null };
    this.jobs.set(file.id, job);
    await this.save(job, file);
  }

  private async edit(
    job: Job,
    message: Extract<JobRequest, { type: "job.edit" }>,
  ): Promise<void> {
    this.mayManage(job.file.owner);
    checkSchedule(message.schedule);
    this.checkName(message.name, job.file.id);
    const rescheduled =
      JSON.stringify(message.schedule) !== JSON.stringify(job.file.schedule);
    const before = job.file.name;
    const sameFile = foldedName(before) === foldedName(message.name);
    if (before !== message.name && sameFile) {
      await this.context.state.remove(jobPath(before));
    }
    await this.save(job, {
      ...job.file,
      name: message.name,
      prompt: message.prompt,
      schedule: message.schedule,
      since: rescheduled ? this.now() : job.file.since,
    });
    if (before === message.name) return;
    if (!sameFile) await this.context.state.remove(jobPath(before));
    await this.context.chats.append(job.file.chatId, {
      type: "chat.renamed",
      at: now(),
      title: message.name,
    });
  }

  private async save(job: Job, file: JobFile): Promise<void> {
    await this.context.state.write(jobPath(file.name), jobFileText(file));
    job.file = file;
    job.nextAt = nextSlot(file, this.context.clock.now());
    this.tell(file.owner, { v: 1, type: "job.changed", job: this.view(job) });
    this.sleepUntilDue();
  }

  private async remove(job: Job): Promise<void> {
    this.jobs.delete(job.file.id);
    await this.context.state.remove(jobPath(job.file.name));
    this.tell(job.file.owner, {
      v: 1,
      type: "job.removed",
      jobId: job.file.id,
    });
    this.sleepUntilDue();
  }

  private async runDue(): Promise<void> {
    const time = this.context.clock.now();
    for (const job of this.jobs.values()) {
      const slot = job.nextAt;
      if (slot === null || slot > time) continue;
      const covered = coveredUntil(job.file, slot, time);
      job.nextAt = nextSlot(job.file, Math.max(covered, time));
      const chat = await this.context.chats.state(job.file.chatId);
      if (this.context.isMember(job.file.owner) && !isBusy(chat)) {
        await this.run(job, randomUUID(), {
          kind: "job",
          ...this.runOf(job),
          scheduledFor: new Date(covered).toISOString(),
        });
      }
      this.tell(job.file.owner, {
        v: 1,
        type: "job.changed",
        job: this.view(job),
      });
    }
    this.sleepUntilDue();
  }

  private async run(
    job: Job,
    turnId: string,
    trigger: TurnTrigger,
  ): Promise<void> {
    await this.context.queue(job.file.chatId, turnId, job.file.owner, trigger);
  }

  private runOf(
    job: Job,
    hops = job.file.hops ?? 0,
  ): { jobId: string; job: string; prompt: string; hops?: number } {
    const { id, name, prompt } = job.file;
    return { jobId: id, job: name, prompt, ...(hops > 0 ? { hops } : {}) };
  }

  private sleepUntilDue(): void {
    this.stopSleeping?.();
    this.stopSleeping = null;
    if (this.closed) return;
    const due = Math.min(
      ...[...this.jobs.values()].flatMap((job) => job.nextAt ?? []),
    );
    if (!Number.isFinite(due)) return;
    this.stopSleeping = this.context.clock.wakeAt(due, () => {
      this.inOrder(() => this.runDue()).catch((error: unknown) => {
        console.error("Could not run a scheduled job", error);
      });
    });
  }

  private owned(userId: string): Job[] {
    return [...this.jobs.values()].filter((job) => job.file.owner === userId);
  }

  private mayHaveJobs(userId: string): void {
    if (!this.context.isMember(userId)) {
      throw new RequestError("forbidden", "Guests cannot set up jobs");
    }
  }

  private mayManage(userId: string): void {
    if (!atLeast(this.context.workspaceRole(userId), "editor")) {
      throw new RequestError("forbidden", "Only editors can set up jobs");
    }
  }

  private checkName(name: string, jobId: string | null): void {
    const taken = [...this.jobs.values()].some(
      (job) =>
        job.file.id !== jobId && foldedName(job.file.name) === foldedName(name),
    );
    if (taken) {
      throw new RequestError(
        "bad-message",
        `A job named ${name} already exists`,
      );
    }
  }

  private view(job: Job): JobView {
    const { webhook, ...file } = job.file;
    return {
      ...file,
      webhookPath:
        webhook === null
          ? null
          : `/hooks/${this.context.workspaceId}/${file.id}/${this.tokenOf(file.id, webhook)}`,
      nextRunAt:
        job.nextAt === null ? null : new Date(job.nextAt).toISOString(),
    };
  }

  private tokenOf(jobId: string, nonce: string): string {
    return hookToken(this.key, this.context.workspaceId, jobId, nonce);
  }

  private tell(userId: string, message: ServerMessage): void {
    for (const tab of this.context.tabs()) {
      if (tab.userId === userId) tab.send(message);
    }
  }

  private now(): string {
    return new Date(this.context.clock.now()).toISOString();
  }

  private inOrder<T>(work: () => Promise<T>): Promise<T> {
    const result = this.work.then(work);
    this.work = result.catch(() => undefined);
    return result;
  }
}
