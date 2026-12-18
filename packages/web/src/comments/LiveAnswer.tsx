import { closingText, threadAnswered } from "@conotes/core";
import type { ChatSummary, Thread } from "@conotes/protocol";
import { useEffect, useLayoutEffect, useRef } from "react";
import type { ReactElement } from "react";
import { agentName, signInWait, waitingFor } from "../agents/agentChoice";
import { useAgents } from "../agents/useAgents";
import { useInbox } from "../inbox/inboxState";
import { Reply } from "../chat/Reply";
import { statusText } from "../chat/ChatList";
import { WorkingDots } from "../ui/WorkingDots";
import { useWorkspace } from "../workspace/WorkspaceContext";

const nearEnd = 48;

export function LiveAnswer({
  chat,
  threadId,
  posted,
  folder,
}: {
  chat: ChatSummary;
  threadId: string;
  posted: Thread["comments"];
  folder: string;
}): ReactElement | null {
  const workspace = useWorkspace();
  const runtimes = useAgents((state) => state.runtimes);
  const turn = useAgents((state) =>
    state.open
      .get(chat.id)
      ?.turns.findLast((item) => threadAnswered(item.trigger) === threadId),
  );
  const unread = useInbox((inbox) => inbox.chats.has(chat.id));
  const item = useRef<HTMLLIElement>(null);
  const height = useRef(0);
  const text = turn === undefined ? "" : closingText(turn);

  useEffect(() => {
    const { agents, side } = workspace;
    agents.open(chat.id);
    const beside = side.get().chatId;
    if (beside !== null && agents.state.get().opened.includes(beside)) {
      agents.open(beside);
    }
  }, [workspace, chat.id]);

  useEffect(() => {
    if (!unread || document.visibilityState !== "visible") return;
    const target = { kind: "chat" as const, chatId: chat.id };
    workspace.client.send({ type: "seen.mark", target });
  }, [workspace, unread, chat.id]);

  useLayoutEffect(() => {
    const card = item.current?.closest(".comment-card");
    if (card == null) return;
    const following =
      card.scrollTop + card.clientHeight >= height.current - nearEnd;
    if (following) card.scrollTop = card.scrollHeight;
    height.current = card.scrollHeight;
  }, [text]);

  if (turn === undefined) return null;
  const failed = turn.status === "failed";
  if (!failed && turn.status !== "running" && turn.status !== "queued") {
    return null;
  }
  const last = posted.at(-1);
  if (failed && turn.endedAt !== null && last !== undefined) {
    if (last.createdAt > turn.endedAt) return null;
  }
  const shown = posted.some(
    ({ author, body }) => author.kind === "agent" && body === text,
  )
    ? ""
    : text;
  return (
    <li ref={item} className="comment" data-live={!failed}>
      <p className="comment-meta">
        <span className="comment-author" data-agent="true">
          {agentName(runtimes, chat.agent)}
        </span>
        {!failed && (
          <span className="comment-working">
            {chat.status !== "queued" && <WorkingDots />}
            {statusText(
              chat,
              waitingFor(runtimes, chat.agent),
              signInWait(runtimes, chat.agent) !== null,
              new Date(),
            )}
          </span>
        )}
      </p>
      {shown !== "" && (
        <div className="comment-body">
          <Reply text={shown} streaming={!failed} folder={folder} />
        </div>
      )}
      {failed && (
        <p className="comment-failed" role="alert">
          {turn.error ?? "The agent could not answer."}
        </p>
      )}
    </li>
  );
}
