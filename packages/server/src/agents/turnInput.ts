import type { TurnInput, TurnTrigger } from "@conotes/protocol";

export function plainInput(
  trigger: Exclude<TurnTrigger, { kind: "comment" }>,
  pathOf: (pageId: string) => string | null,
): TurnInput {
  switch (trigger.kind) {
    case "message": {
      const pageId = trigger.context?.pageId ?? null;
      const path = pageId === null ? null : pathOf(pageId);
      return {
        kind: "message",
        text: trigger.text,
        page: pageId === null || path === null ? null : { pageId, path },
        selection: trigger.context?.selection ?? null,
      };
    }
    case "job":
      return {
        kind: "job",
        job: trigger.job,
        prompt: trigger.prompt,
        scheduled: trigger.scheduledFor !== null,
      };
    case "webhook":
      return {
        kind: "webhook",
        job: trigger.job,
        prompt: trigger.prompt,
        payload: trigger.payload,
      };
  }
}
