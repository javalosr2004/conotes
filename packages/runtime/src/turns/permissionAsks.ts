import { randomUUID } from "node:crypto";
import type {
  PermissionOption,
  RequestPermissionResponse,
} from "@agentclientprotocol/sdk";
import type { RuntimeTurnEvent } from "@conotes/protocol";

type Outcome = RequestPermissionResponse["outcome"];

export class PermissionAsks {
  private readonly waiting = new Map<string, (outcome: Outcome) => void>();
  private cancelled = false;

  constructor(private readonly event: (event: RuntimeTurnEvent) => void) {}

  ask(
    title: string,
    stepId: string | null,
    options: readonly PermissionOption[],
  ): Promise<Outcome> {
    if (this.cancelled) return Promise.resolve({ outcome: "cancelled" });
    const requestId = randomUUID();
    const answered = new Promise<Outcome>((resolve) => {
      this.waiting.set(requestId, resolve);
    });
    this.event({
      type: "permission.asked",
      requestId,
      title,
      stepId,
      options: options.slice(0, 8).map((option) => ({
        optionId: option.optionId.slice(0, 200),
        name: option.name.slice(0, 200) || option.kind,
        kind: option.kind,
      })),
    });
    return answered;
  }

  answer(requestId: string, optionId: string): void {
    this.waiting.get(requestId)?.({ outcome: "selected", optionId });
    this.waiting.delete(requestId);
  }

  cancel(): void {
    this.cancelled = true;
    for (const resolve of this.waiting.values()) {
      resolve({ outcome: "cancelled" });
    }
    this.waiting.clear();
  }
}
