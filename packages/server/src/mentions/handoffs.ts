import type { TurnTrigger } from "@conotes/protocol";
import type { AgentContext } from "../agents/agentContext";

const chainKeptMs = 24 * 60 * 60_000;

export function chainOf(trigger: TurnTrigger): string | null {
  return "chain" in trigger ? (trigger.chain ?? null) : null;
}

export function handedTooFar(allowed: number): string {
  return allowed === 0
    ? "this computer lets only people start agents"
    : `agents already started ${String(allowed)} turns from this request`;
}

export class HandoffBudget {
  private readonly used = new Map<string, { count: number; at: number }>();
  private readonly noted = new Map<string, number>();

  constructor(private readonly context: AgentContext) {}

  refusal(runtimeId: string, chain: string): string | null {
    const allowed =
      this.context.runtimes.get(runtimeId)?.status.agentHandoffs ?? 0;
    return (this.used.get(chain)?.count ?? 0) < allowed
      ? null
      : handedTooFar(allowed);
  }

  take(chain: string): void {
    const now = this.forgetOld();
    const count = (this.used.get(chain)?.count ?? 0) + 1;
    this.used.set(chain, { count, at: now });
  }

  firstRefusalOn(chain: string, pageId: string): boolean {
    const key = JSON.stringify([chain, pageId]);
    if (this.noted.has(key)) return false;
    this.noted.set(key, this.forgetOld());
    return true;
  }

  private forgetOld(): number {
    const now = Date.now();
    for (const [known, use] of this.used) {
      if (now - use.at > chainKeptMs) this.used.delete(known);
    }
    for (const [known, at] of this.noted) {
      if (now - at > chainKeptMs) this.noted.delete(known);
    }
    return now;
  }
}
