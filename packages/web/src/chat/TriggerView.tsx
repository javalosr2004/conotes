import { plainMentions } from "@conotes/core";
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
      title={entry?.title}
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
          <p className="you-text">{plainMentions(trigger.text)}</p>
        </div>
      );
    case "mention":
      return (
        <div className="you is-comment">
          <PageChip pageId={trigger.pageId}>
            <span className="context-quote">
              {trigger.threadId === null ? "Page" : "Comment"} · from{" "}
              {trigger.by}
            </span>
          </PageChip>
          <p className="you-text">{plainMentions(trigger.text)}</p>
        </div>
      );
    case "job":
    case "webhook":
      return <JobRun trigger={trigger} />;
  }
}

const runTime = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

function runLabel(trigger: Extract<TurnTrigger, { kind: "job" | "webhook" }>) {
  if (trigger.kind === "webhook") return "called by its webhook";
  return trigger.scheduledFor === null
    ? "started by hand"
    : `scheduled for ${runTime.format(Date.parse(trigger.scheduledFor))}`;
}

function payloadSize(payload: string): string {
  const bytes = new TextEncoder().encode(payload).length;
  return bytes < 1024
    ? `${String(bytes)} bytes`
    : `${(bytes / 1024).toFixed(1)} KB`;
}

function JobRun({
  trigger,
}: {
  trigger: Extract<TurnTrigger, { kind: "job" | "webhook" }>;
}): ReactElement {
  return (
    <div className="job-run">
      <p className="job-run-head">
        <Icon name={trigger.kind === "job" ? "clock" : "link"} />
        <span>
          <span className="job-run-name">{trigger.job}</span>{" "}
          {runLabel(trigger)}
        </span>
      </p>
      <p className="job-run-prompt">{trigger.prompt}</p>
      {trigger.kind === "webhook" &&
        (trigger.payload === "" ? (
          <p>No payload</p>
        ) : (
          <details className="job-payload">
            <summary>Payload · {payloadSize(trigger.payload)}</summary>
            <pre>{trigger.payload}</pre>
          </details>
        ))}
    </div>
  );
}
