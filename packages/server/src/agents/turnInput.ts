import type { TurnInput, TurnTrigger } from "@conotes/protocol";
import type { Comments } from "../comments/comments";

function pageInput(
  pageId: string,
  text: string,
  pathOf: (pageId: string) => string | null,
  selection: Extract<TurnInput, { kind: "message" }>["selection"],
): TurnInput {
  const path = pathOf(pageId);
  return {
    kind: "message",
    text,
    page: path === null ? null : { pageId, path },
    selection,
  };
}

export function turnInputOf(
  trigger: TurnTrigger,
  comments: Pick<Comments, "inputFor">,
  pathOf: (pageId: string) => string | null,
): Promise<TurnInput | null> | TurnInput {
  switch (trigger.kind) {
    case "message": {
      const pageId = trigger.context?.pageId ?? null;
      if (pageId === null) {
        return {
          kind: "message",
          text: trigger.text,
          page: null,
          selection: null,
        };
      }
      return pageInput(
        pageId,
        trigger.text,
        pathOf,
        trigger.context?.selection ?? null,
      );
    }
    case "comment":
      return comments.inputFor(
        trigger.pageId,
        trigger.threadId,
        trigger.commentId,
        trigger.text,
      );
    case "mention":
      if (trigger.threadId !== null && trigger.commentId !== null) {
        return comments.inputFor(
          trigger.pageId,
          trigger.threadId,
          trigger.commentId,
          trigger.text,
        );
      }
      return pageInput(
        trigger.pageId,
        `${trigger.by} mentioned you on this page:\n\n${trigger.text}\n\nDo what they ask, on the page if it asks for changes.`,
        pathOf,
        null,
      );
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
