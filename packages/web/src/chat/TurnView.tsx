import { isAsking } from "@conotes/core";
import type { TurnState } from "@conotes/core";
import type { ReactElement } from "react";
import {
  agentName,
  findAgent,
  signInWait,
  waitingFor,
} from "../agents/agentChoice";
import { openSignIn } from "../settings/openSignIn";
import type { UndoRefusal } from "../agents/agentsState";
import { useAgents } from "../agents/useAgents";
import { Icon } from "../ui/icons";
import { WorkingDots } from "../ui/WorkingDots";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { EditCard, fileTitle } from "./parts/EditCard";
import { ArtifactView } from "./parts/Artifacts";
import { PermissionPrompt, QuestionPrompt } from "./parts/Prompts";
import { PluginProposal } from "../plugins/PluginProposal";
import { StepGroup } from "./parts/StepGroup";
import { Reply } from "./Reply";
import { TriggerView } from "./TriggerView";
import { turnSegments, undoableEdits } from "./turnSegments";
import type { Segment } from "./turnSegments";

const refusalText: Record<UndoRefusal["reason"], string> = {
  "turn-running":
    "This turn is still running. Stop it or wait for it to finish, then undo.",
  "already-undone": "These changes were already undone.",
  "nothing-to-undo":
    "Nothing to undo: none of these changes are still on the page.",
  "later-edits": "Later edits changed the same parts",
  "too-large": "CoNotes kept no copy",
};

const refusalNext: Partial<Record<UndoRefusal["reason"], string>> = {
  "later-edits": ". Undo those first, or change it by hand.",
  "too-large":
    " from before the change, as it keeps copies only of pages and smaller files. Change it by hand.",
};

export function refusalMessage(refusal: UndoRefusal): string {
  const lead =
    refusal.request === "edit.moveToChat" ? "Could not move the text. " : "";
  const next = refusalNext[refusal.reason];
  if (next === undefined) return lead + refusalText[refusal.reason];
  const where =
    refusal.paths.length === 0
      ? ""
      : ` of ${refusal.paths.map(fileTitle).join(", ")}`;
  return `${lead}${refusalText[refusal.reason]}${where}${next}`;
}

const stopNotes: Partial<Record<string, string>> = {
  max_tokens: "The reply reached its length limit.",
  max_turn_requests: "The agent reached its step limit.",
  refusal: "The agent declined to continue.",
};

function Status({
  chatId,
  turn,
  agent,
}: {
  chatId: string;
  turn: TurnState;
  agent: string;
}): ReactElement | null {
  const workspace = useWorkspace();
  const runtimes = useAgents((state) => state.runtimes);
  const cancel = (): void => {
    workspace.agents.cancel(chatId, turn.turnId);
  };
  if (turn.status === "running") {
    const signIn = signInWait(runtimes, turn.agent);
    if (signIn !== null) {
      return (
        <div className="turn-status" data-status="signing-in">
          <span className="turn-sign-in">
            <Icon name="lock" />
            {signIn}
          </span>
          <button
            type="button"
            className="button turn-sign-in-button"
            onClick={() => {
              const found = findAgent(runtimes, turn.agent);
              if (found !== null) openSignIn(workspace, found);
            }}
          >
            Sign in
          </button>
        </div>
      );
    }
  }
  if (turn.status === "queued" || turn.status === "running") {
    const waiting =
      turn.status === "queued" ? waitingFor(runtimes, turn.agent) : null;
    const asking = isAsking(turn);
    const label =
      turn.status === "queued"
        ? waiting === null
          ? "Queued"
          : `Waiting for ${waiting}`
        : asking
          ? `${agent} is waiting for you`
          : `${agent} is working`;
    return (
      <div className="turn-status" data-status={turn.status}>
        {turn.status === "running" && !asking && <WorkingDots />}
        <span>{label}</span>
        {turn.status === "queued" && (
          <button type="button" className="button" onClick={cancel}>
            Cancel
          </button>
        )}
      </div>
    );
  }
  const note =
    turn.status === "failed"
      ? turn.error
      : turn.status === "cancelled"
        ? "Stopped."
        : (stopNotes[turn.stopReason ?? ""] ?? null);
  const undoable = undoableEdits(turn) > 0;
  if (note === null && !undoable && turn.undone === null) return null;
  return (
    <div className="turn-status" data-status={turn.status}>
      {note !== null && (
        <span className={turn.status === "failed" ? "turn-error" : undefined}>
          {turn.status === "failed" && <Icon name="warning" />}
          {note}
        </span>
      )}
      {turn.undone !== null && <span>Changes undone.</span>}
      {undoable && (
        <button
          type="button"
          className="button"
          onClick={() => {
            workspace.agents.undo(chatId, turn.turnId, null);
          }}
        >
          <Icon name="undo" />
          Undo changes
        </button>
      )}
    </div>
  );
}

function SegmentView({
  chatId,
  turn,
  agent,
  segment,
}: {
  chatId: string;
  turn: TurnState;
  agent: string;
  segment: Segment;
}): ReactElement {
  const { agents, side } = useWorkspace();
  const { turnId } = turn;
  const backToComposer = (): void => {
    side.update((panel) => ({ ...panel, focus: panel.focus + 1 }));
  };
  switch (segment.kind) {
    case "text":
      return <Reply text={segment.text} streaming={segment.streaming} />;
    case "steps":
      return <StepGroup steps={segment.steps} />;
    case "edit": {
      const { editId } = segment.part;
      return (
        <EditCard
          part={segment.part}
          turnEnded={turn.status !== "running" && turn.status !== "queued"}
          ownUndo={undoableEdits(turn) > 1}
          onUndo={() => {
            agents.undo(chatId, turnId, editId);
          }}
          onMoveToChat={() => {
            agents.moveToChat(chatId, turnId, editId);
          }}
        />
      );
    }
    case "permission": {
      const { requestId } = segment.part;
      return (
        <PermissionPrompt
          part={segment.part}
          agent={agent}
          onAnswer={(optionId) => {
            agents.answerPermission(chatId, turnId, requestId, optionId);
            backToComposer();
          }}
        />
      );
    }
    case "question": {
      const { questionId } = segment.part;
      return (
        <QuestionPrompt
          part={segment.part}
          agent={agent}
          onAnswer={(answer) => {
            agents.answerQuestion(chatId, turnId, questionId, answer);
            backToComposer();
          }}
        />
      );
    }
    case "plugin":
      return <PluginProposal part={segment.part} agent={agent} />;
    case "shown":
      return (
        <div className="shown">
          <p className="shown-title">
            <Icon name="artifact" />
            Showing {fileTitle(segment.part.path)}
          </p>
          {/\.(svg|html?)$/i.test(segment.part.path) && (
            <ArtifactView path={segment.part.path} version={segment.key} />
          )}
        </div>
      );
  }
}

export function TurnView({
  chatId,
  turn,
  contextShown,
}: {
  chatId: string;
  turn: TurnState;
  contextShown: boolean;
}): ReactElement {
  const { agents } = useWorkspace();
  const runtimes = useAgents((state) => state.runtimes);
  const refusals = useAgents((state) => state.refusals);
  const agent = agentName(runtimes, turn.agent);
  const mine = refusals.filter((refusal) => refusal.turnId === turn.turnId);
  return (
    <article className="turn" data-status={turn.status}>
      <TriggerView trigger={turn.trigger} contextShown={contextShown} />
      <div className="turn-body" aria-busy={turn.status === "running"}>
        {turnSegments(turn).map((segment) => (
          <SegmentView
            key={segment.key}
            chatId={chatId}
            turn={turn}
            agent={agent}
            segment={segment}
          />
        ))}
        {turn.sources.length > 0 && (
          <ul className="sources" aria-label="Sources">
            {turn.sources.map((source) => (
              <li key={source.url}>
                <a href={source.url} target="_blank" rel="noreferrer">
                  <Icon name="globe" />
                  <span>{source.title ?? new URL(source.url).hostname}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
        <Status chatId={chatId} turn={turn} agent={agent} />
        {mine.map((refusal) => (
          <p key={refusal.editId ?? "turn"} className="refusal" role="alert">
            <span>{refusalMessage(refusal)}</span>
            <button
              type="button"
              className="button icon"
              aria-label="Dismiss"
              onClick={() => {
                agents.dismissRefusal(refusal.turnId, refusal.editId);
              }}
            >
              <Icon name="close" />
            </button>
          </p>
        ))}
      </div>
    </article>
  );
}
