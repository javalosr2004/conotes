import type { TurnState } from "@conotes/core";
import type { ChatContext, TurnTrigger } from "@conotes/protocol";
import type { ReactElement, ReactNode } from "react";
import { Icon } from "../ui/icons";
import { openPageById } from "../workspace/actions";
import { useEntryById, useWorkspace } from "../workspace/WorkspaceContext";

function PageChip({
  pageId,
  children,
}: {
  pageId: string;
  children?: ReactNode;
}): ReactElement {
  const workspace = useWorkspace();
  const entry = useEntryById(pageId);
  return (
    <button
      type="button"
      className="context-chip"
      onClick={() => {
        openPageById(workspace, pageId);
      }}
    >
      <Icon name="page" />
      <span className="context-page">{entry?.title ?? "A page"}</span>
      {children}
    </button>
  );
}

export function ContextLine({
  context,
}: {
  context: ChatContext;
}): ReactElement {
  return (
    <PageChip pageId={context.pageId}>
      {context.selection !== null && (
        <span className="context-quote">“{context.selection.quote}”</span>
      )}
    </PageChip>
  );
}

function pageOf(turn: TurnState | undefined): string | null {
  const trigger = turn?.trigger;
  if (trigger?.kind !== "message" || trigger.context === null) return null;
  return trigger.context.selection === null ? trigger.context.pageId : null;
}

export function sameContext(
  previous: TurnState | undefined,
  turn: TurnState,
): boolean {
  const page = pageOf(turn);
  return page !== null && page === pageOf(previous);
}

export function TriggerView({
  trigger,
  contextShown,
}: {
  trigger: TurnTrigger;
  contextShown: boolean;
}): ReactElement {
  switch (trigger.kind) {
    case "message":
      return (
        <div className="you">
          {trigger.context !== null && contextShown && (
            <ContextLine context={trigger.context} />
          )}
          <p className="you-text">{trigger.text}</p>
        </div>
      );
    case "comment":
      return (
        <div className="you is-comment">
          <PageChip pageId={trigger.pageId}>
            <span className="context-quote">Comment</span>
          </PageChip>
          <p className="you-text">{trigger.text}</p>
        </div>
      );
    case "job":
    case "webhook":
      return (
        <div className="you is-job">
          <p className="you-text">
            {trigger.kind === "job" ? "Scheduled job" : "Webhook"}:{" "}
            {trigger.job}
          </p>
        </div>
      );
  }
}
