import type { Thread } from "@conotes/protocol";
import type { ReactElement } from "react";
import { agentName } from "../agents/agentChoice";
import { useAgents } from "../agents/useAgents";
import type { PageSession } from "../page/pageSession";
import { showChat } from "../side/panelState";
import { MentionText } from "../mentions/MentionText";
import { Icon } from "../ui/icons";
import { WorkingDots } from "../ui/WorkingDots";
import { useWorkspace } from "../workspace/WorkspaceContext";
import {
  agentTarget,
  dismissComment,
  replyTo,
  resolveThread,
  retryComment,
  showCard,
} from "./commentActions";
import { CommentForm } from "./CommentForm";
import { isResolved, pendingReplies } from "./commentsState";
import type { CommentsState, PendingComment } from "./commentsState";
import { quoteText } from "./quoteText";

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

function ThreadChats({ threadId }: { threadId: string }): ReactElement | null {
  const workspace = useWorkspace();
  const chats = useAgents((state) => state.chats);
  const runtimes = useAgents((state) => state.runtimes);
  const here = [...chats.values()].filter(
    (chat) => chat.thread?.threadId === threadId,
  );
  if (here.length === 0) return null;
  return (
    <div className="thread-chats">
      {here.map((chat) => (
        <button
          key={chat.id}
          type="button"
          className="sent-to"
          onClick={() => {
            workspace.side.update((panel) => showChat(panel, chat.id));
          }}
        >
          <Icon name="chat" />
          <span className="sent-to-label">
            Open as chat
            {here.length > 1 && ` · ${agentName(runtimes, chat.agent)}`}
          </span>
          {(chat.status === "running" || chat.status === "asking") && (
            <WorkingDots />
          )}
        </button>
      ))}
    </div>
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
      <p className="comment-body">
        <MentionText text={comment.body} />
      </p>
      {comment.sentTo !== undefined && (
        <SentTo chatId={comment.sentTo.chatId} />
      )}
    </li>
  );
}

function PendingCommentView({
  session,
  pending,
}: {
  session: PageSession;
  pending: PendingComment;
}): ReactElement {
  const workspace = useWorkspace();
  return (
    <li className="comment is-pending">
      <p className="comment-body">
        <MentionText text={pending.body} />
      </p>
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

export function ThreadBody({
  session,
  threadId,
  comments,
  canComment,
  agentReady,
}: {
  session: PageSession;
  threadId: string;
  comments: CommentsState;
  canComment: boolean;
  agentReady: boolean | null;
}): ReactElement {
  const workspace = useWorkspace();
  const thread = comments.threads?.find((item) => item.id === threadId);
  const starting = comments.pending.filter(
    (item) => item.threadId === threadId && item.anchor !== null,
  );
  const resolved = thread !== undefined && isResolved(comments, thread);
  return (
    <>
      {thread?.range === null && (
        <p className="thread-quote">
          No longer on the page · {quoteText(thread.anchor.quote)}
        </p>
      )}
      <ol className="thread-comments">
        {thread?.comments.map((comment) => (
          <CommentView key={comment.id} comment={comment} />
        ))}
        {[...starting, ...pendingReplies(comments, threadId)].map((pending) => (
          <PendingCommentView
            key={pending.commentId}
            session={session}
            pending={pending}
          />
        ))}
      </ol>
      <ThreadChats threadId={threadId} />
      {thread !== undefined && !resolved && canComment && (
        <CommentForm
          label="Reply"
          placeholder="Reply…"
          focusKey={0}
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
      )}
    </>
  );
}

export function ResolveButton({
  session,
  thread,
  resolved,
}: {
  session: PageSession;
  thread: Thread;
  resolved: boolean;
}): ReactElement {
  const workspace = useWorkspace();
  return (
    <button
      type="button"
      className="button"
      onClick={() => {
        resolveThread(workspace, session, thread.id, !resolved);
        if (!resolved) showCard(session, null);
      }}
    >
      <Icon name={resolved ? "restore" : "check"} />
      {resolved ? "Reopen" : "Resolve"}
    </button>
  );
}
