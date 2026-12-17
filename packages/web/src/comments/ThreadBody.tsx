import type { Thread } from "@conotes/protocol";
import { useState } from "react";
import type { ReactElement } from "react";
import { agentName } from "../agents/agentChoice";
import { useAgents } from "../agents/useAgents";
import type { PageSession } from "../page/pageSession";
import { showChat } from "../side/panelState";
import { Icon } from "../ui/icons";
import { WorkingDots } from "../ui/WorkingDots";
import { useWorkspace } from "../workspace/WorkspaceContext";
import {
  agentTarget,
  dismissComment,
  replyTo,
  resolveThread,
  retryComment,
} from "./commentActions";
import { CommentForm } from "./CommentForm";
import type { PendingComment } from "./commentsState";

type Comment = Thread["comments"][number];

const timeFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

function SentTo({ chatId }: { chatId: string }): ReactElement {
  const workspace = useWorkspace();
  const chat = useAgents((state) => state.chats.get(chatId));
  const agent = useAgents((state) =>
    chat === undefined ? "an agent" : agentName(state.runtimes, chat.agent),
  );
  const working = chat?.status === "running" || chat?.status === "asking";
  return (
    <button
      type="button"
      className="sent-to"
      title={chat === undefined ? "Open the chat" : `Open “${chat.title}”`}
      onClick={() => {
        workspace.side.update((panel) => showChat(panel, chatId));
      }}
    >
      <Icon name="chat" />
      <span className="sent-to-label">Sent to {agent}</span>
      {working && <WorkingDots />}
    </button>
  );
}

function CommentView({ comment }: { comment: Comment }): ReactElement {
  const { author } = comment;
  return (
    <li className="comment">
      <p className="comment-meta">
        <span className="comment-author" data-agent={author.kind === "agent"}>
          {author.name}
        </span>
        <time dateTime={comment.createdAt}>
          {timeFormat.format(new Date(comment.createdAt))}
        </time>
      </p>
      <p className="comment-body">{comment.body}</p>
      {comment.sentTo !== undefined && (
        <SentTo chatId={comment.sentTo.chatId} />
      )}
    </li>
  );
}

export function PendingCommentView({
  session,
  pending,
}: {
  session: PageSession;
  pending: PendingComment;
}): ReactElement {
  const workspace = useWorkspace();
  return (
    <li className="comment is-pending">
      <p className="comment-body">{pending.body}</p>
      {pending.failed === null ? (
        <p className="comment-meta">Sending…</p>
      ) : (
        <div className="comment-failed" role="alert">
          <span>{pending.failed}</span>
          <button
            type="button"
            className="button"
            onClick={() => {
              retryComment(workspace, session, pending.commentId);
            }}
          >
            Retry
          </button>
          <button
            type="button"
            className="button"
            onClick={() => {
              dismissComment(session, pending.commentId);
            }}
          >
            Dismiss
          </button>
        </div>
      )}
    </li>
  );
}

export function ThreadCard({
  session,
  thread,
  resolved,
  replies,
  active,
  agentReady,
  onActivate,
}: {
  session: PageSession;
  thread: Thread & { range: { from: number; to: number } | null };
  resolved: boolean;
  replies: readonly PendingComment[];
  active: boolean;
  agentReady: boolean | null;
  onActivate: () => void;
}): ReactElement {
  const workspace = useWorkspace();
  const [replyFocus, setReplyFocus] = useState(0);
  return (
    <article
      className="thread"
      data-active={active}
      data-resolved={resolved}
      aria-label={`Comment on “${thread.anchor.quote}”`}
    >
      <button type="button" className="thread-quote" onClick={onActivate}>
        {thread.range === null && (
          <span className="thread-detached">No longer on the page · </span>
        )}
        “{thread.anchor.quote}”
      </button>
      <ol className="thread-comments">
        {thread.comments.map((comment) => (
          <CommentView key={comment.id} comment={comment} />
        ))}
        {replies.map((pending) => (
          <PendingCommentView
            key={pending.commentId}
            session={session}
            pending={pending}
          />
        ))}
      </ol>
      {active && !resolved ? (
        <CommentForm
          label="Reply"
          placeholder="Reply…"
          focusKey={replyFocus}
          agentReady={agentReady}
          onCancel={null}
          onSubmit={(body, toAgent) => {
            replyTo(
              workspace,
              session,
              thread.id,
              body,
              toAgent ? agentTarget(workspace) : null,
            );
          }}
        />
      ) : null}
      <div className="thread-actions">
        {!active && !resolved && (
          <button
            type="button"
            className="button"
            onClick={() => {
              onActivate();
              setReplyFocus((count) => count + 1);
            }}
          >
            Reply
          </button>
        )}
        <button
          type="button"
          className="button"
          onClick={() => {
            resolveThread(workspace, session, thread.id, !resolved);
          }}
        >
          <Icon name={resolved ? "restore" : "check"} />
          {resolved ? "Reopen" : "Resolve"}
        </button>
      </div>
    </article>
  );
}
