import type { AgentOptions } from "./agentStates";

export class LearnedOptions {
  readonly known = new Map<string, AgentOptions>();

  constructor(private readonly changed: () => Promise<void>) {}

  learn(agent: string, options: Partial<AgentOptions>): void {
    const empty = { models: [], defaultModel: null, efforts: [] };
    this.known.set(agent, { ...empty, ...this.known.get(agent), ...options });
    void this.changed();
  }
}
