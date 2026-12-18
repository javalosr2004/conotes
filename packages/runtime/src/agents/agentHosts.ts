import { AgentHost } from "./agentHost";
import { optionsOf } from "./agentStates";
import type { SignInMethod } from "./agentHost";
import type { AgentCommand } from "./catalog";
import type { LearnedOptions } from "./learnedOptions";

export interface AgentHostsOptions {
  commandOf: (agent: string) => AgentCommand | null | undefined;
  stopped: (agent: string) => void;
  signInChanged: (agent: string, state: string) => void;
  learned: LearnedOptions;
  folder: string;
}

export class AgentHosts {
  private readonly hosts = new Map<string, Promise<AgentHost>>();
  private readonly methods = new Map<string, SignInMethod[]>();
  private closed = false;

  constructor(private readonly options: AgentHostsOptions) {}

  get(agent: string): Promise<AgentHost> {
    if (this.closed) {
      return Promise.reject(new Error("This computer has disconnected"));
    }
    const existing = this.hosts.get(agent);
    if (existing !== undefined) return existing;
    const command = this.options.commandOf(agent);
    if (command === undefined || command === null) {
      return Promise.reject(
        new Error(`${agent} is not available on this computer`),
      );
    }
    const starting = AgentHost.start(
      command,
      (state) => {
        this.options.signInChanged(agent, state);
      },
      (commands) => {
        this.options.learned.learn(agent, { commands });
      },
    );
    this.hosts.set(agent, starting);
    starting.then(
      (host) => {
        this.methods.set(agent, host.signInMethods);
        void host.stopped.then(() => {
          if (this.hosts.get(agent) !== starting) return;
          this.hosts.delete(agent);
          this.options.stopped(agent);
        });
      },
      () => {
        if (this.hosts.get(agent) === starting) this.hosts.delete(agent);
      },
    );
    return starting;
  }

  async checkSignIns(agents: readonly string[]): Promise<void> {
    await Promise.all(
      agents.map(async (agent) => {
        const host = await this.get(agent).catch(() => null);
        if (host === null) return;
        const state = await host.signInState().catch(() => "unknown");
        this.options.signInChanged(agent, state ?? "authenticated");
        if (state === null || state === "authenticated") {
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

  running(agent: string): Promise<AgentHost> | undefined {
    return this.hosts.get(agent);
  }

  signInMethods(agent: string): SignInMethod[] {
    return this.methods.get(agent) ?? [];
  }

  async stop(agent: string): Promise<void> {
    const host = this.hosts.get(agent);
    this.hosts.delete(agent);
    this.options.stopped(agent);
    (await host?.catch(() => null))?.close();
  }

  async close(): Promise<void> {
    this.closed = true;
    const hosts = await Promise.allSettled(this.hosts.values());
    for (const host of hosts) {
      if (host.status === "fulfilled") host.value.close();
    }
    this.hosts.clear();
  }
}
