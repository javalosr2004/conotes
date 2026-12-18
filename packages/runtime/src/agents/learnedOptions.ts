import { isDeepStrictEqual } from "node:util";
import type { AgentOptions } from "./agentStates";

export class LearnedOptions {
  readonly known = new Map<string, AgentOptions>();

  constructor(private readonly changed: () => Promise<void>) {}

  learn(agent: string, options: Partial<AgentOptions>): void {
    const empty = {
      models: [],
      defaultModel: null,
      efforts: [],
      defaultEffort: null,
    };
    const before = this.known.get(agent);
    const after = { ...empty, ...before, ...options };
    if (isDeepStrictEqual(before, after)) return;
    this.known.set(agent, after);
    this.changed().catch((error: unknown) => {
      console.error("Could not announce what an agent offers", error);
    });
  }
}
