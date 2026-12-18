import { AgentHost } from "./agentHost";
import { optionsOf } from "./agentStates";
import type { SignInMethod } from "./agentHost";
import type { AgentCommand } from "./catalog";
import type { LearnedOptions } from "./learnedOptions";

export interface AgentHostsOptions {
  commandOf: (agent: string) => AgentCommand | null | undefined;
  sharedByChats: (agent: string) => boolean;
  stopped: (which: { agent: string; chatId?: string }) => void;
  signInChanged: (agent: string, state: string) => void;
  learned: LearnedOptions;
  folder: string;
  idleMs?: number;
}

interface Running {
  agent: string;
  chatId: string | null;
  host: Promise<AgentHost>;
  idle: NodeJS.Timeout | null;
}

export class AgentHosts {
  private readonly processes = new Map<string, Running>();
  private readonly methods = new Map<string, SignInMethod[]>();
  private closed = false;

  constructor(private readonly options: AgentHostsOptions) {}

  get(agent: string, chatId: string | null = null): Promise<AgentHost> {
    if (this.closed) {
      return Promise.reject(new Error("This computer has disconnected"));
    }
    const running = this.find(agent, chatId) ?? this.start(agent, chatId);
    if (running === null) {
      return Promise.reject(
        new Error(`${agent} is not available on this computer`),
      );
    }
    this.stayOpen(running);
    if (running.chatId === null) this.closeWhenIdle(running);
    return running.host;
  }

  running(agent: string, chatId: string): Promise<AgentHost> | undefined {
    return this.find(agent, chatId)?.host;
  }

  turnEnded(agent: string, chatId: string): void {
    const running = this.find(agent, chatId);
    if (running !== undefined) this.closeWhenIdle(running);
  }

  chatDeleted(chatId: string): void {
    for (const running of [...this.processes.values()]) {
      if (running.chatId === chatId) void this.end(running);
    }
  }

  private key(agent: string, chatId: string | null): string {
    return JSON.stringify([
      agent,
      this.options.sharedByChats(agent) ? null : chatId,
    ]);
  }

  private find(agent: string, chatId: string | null): Running | undefined {
    return this.processes.get(this.key(agent, chatId));
  }

  private start(agent: string, chatId: string | null): Running | null {
    const command = this.options.commandOf(agent);
    if (command === undefined || command === null) return null;
    const host = AgentHost.start(
      command,
      (state) => {
        this.options.signInChanged(agent, state);
      },
      (commands) => {
        this.options.learned.learn(agent, { commands });
      },
    );
    const running: Running = {
      agent,
      chatId: this.options.sharedByChats(agent) ? null : chatId,
      host,
      idle: null,
    };
    this.processes.set(this.key(agent, chatId), running);
    host.then(
      (ready) => {
        this.methods.set(agent, ready.signInMethods);
        void ready.stopped.then(() => {
          if (this.forget(running)) this.tellStopped(running);
        });
      },
      () => this.forget(running),
    );
    return running;
  }

  private stayOpen(running: Running): void {
    if (running.idle !== null) clearTimeout(running.idle);
    running.idle = null;
  }

  private closeWhenIdle(running: Running): void {
    if (this.options.sharedByChats(running.agent)) return;
    this.stayOpen(running);
    running.idle = setTimeout(
      () => {
        void this.endIfResumable(running);
      },
      this.options.idleMs ?? 10 * 60_000,
    );
    running.idle.unref();
  }

  private async endIfResumable(running: Running): Promise<void> {
    const host = await running.host.catch(() => null);
    if (host === null || running.idle === null) return;
    if (running.chatId === null || host.canLoad) await this.end(running);
  }

  private forget(running: Running): boolean {
    const key = this.key(running.agent, running.chatId);
    this.stayOpen(running);
    return this.processes.get(key) === running && this.processes.delete(key);
  }

  private tellStopped({ agent, chatId }: Running): void {
    this.options.stopped(chatId === null ? { agent } : { agent, chatId });
  }

  private async end(running: Running): Promise<void> {
    if (!this.forget(running)) return;
    this.tellStopped(running);
    (await running.host.catch(() => null))?.close();
  }

  async checkSignIns(agents: readonly string[]): Promise<void> {
    await Promise.all(
      agents.map(async (agent) => {
        const host = await this.get(agent).catch(() => null);
        if (host === null) return;
        const state = await host.signInState().catch(() => "unknown");
        this.options.signInChanged(agent, state ?? "authenticated");
        if (state !== "unauthenticated") {
          await this.learnOptions(agent, host);
        }
      }),
    );
  }

  private async learnOptions(agent: string, host: AgentHost): Promise<void> {
    const known = this.options.learned.known.get(agent);
    if (!host.canClose || (known?.models.length ?? 0) > 0) return;
    const options = await host
      .sessionOptions(this.options.folder)
      .catch(() => null);
    if (options === null || options.length === 0) return;
    this.options.learned.learn(agent, optionsOf(options));
  }

  signInMethods(agent: string): SignInMethod[] {
    return this.methods.get(agent) ?? [];
  }

  async stop(agent: string): Promise<void> {
    await Promise.all(
      [...this.processes.values()]
        .filter((running) => running.agent === agent)
        .map((running) => this.end(running)),
    );
  }

  async close(): Promise<void> {
    this.closed = true;
    const running = [...this.processes.values()];
    this.processes.clear();
    for (const process of running) this.stayOpen(process);
    const hosts = await Promise.allSettled(running.map(({ host }) => host));
    for (const host of hosts) {
      if (host.status === "fulfilled") host.value.close();
    }
  }
}
