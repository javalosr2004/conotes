import type { Thread } from "@conotes/protocol";
import type { ReactElement } from "react";
import { agentName, agentOptions } from "../agents/agentChoice";
import { threadChats } from "../agents/agentsState";
import { useAgents } from "../agents/useAgents";
import type { PageSession } from "../page/pageSession";
import { showChat } from "../side/panelState";
import { Reply } from "../chat/Reply";
import { Icon } from "../ui/icons";
import { entryById, folderOf } from "../workspace/pageTree";
import { useWorkspace, useWorkspaceState } from "../workspace/WorkspaceContext";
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
import { keptLines } from "./keptLines";
import { LiveAnswer } from "./LiveAnswer";
import { quoteText } from "./quoteText";

type Comment = Thread["comments"][number];

const timeFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

function SentTo({ chatId }: { chatId: string }): ReactElement {
  const agent = useAgents((state) => {
    const chat = state.chats.get(chatId);
    return chat === undefined
      ? "an agent"
      : agentName(state.runtimes, chat.agent);
  });
  return <p className="sent-note">Sent to {agent}</p>;
}

function ThreadChats({ threadId }: { threadId: string }): ReactElement | null {
  const workspace = useWorkspace();
  const chats = useAgents((state) => state.chats);
  const runtimes = useAgents((state) => state.runtimes);
  const here = threadChats(chats, threadId);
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
        </button>
      ))}
    </div>
  );
}

function CommentView({
  comment,
  folder,
}: {
  comment: Comment;
  folder: string;
}): ReactElement {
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
      <div className="comment-body">
        <Reply
          text={
            author.kind === "person" ? keptLines(comment.body) : comment.body
          }
          streaming={false}
          folder={folder}
        />
      </div>
      {comment.sentTo !== undefined && (
        <SentTo chatId={comment.sentTo.chatId} />
      )}
    </li>
  );
}

function PendingCommentView({
  session,
  pending,
  folder,
}: {
  session: PageSession;
  pending: PendingComment;
  folder: string;
}): ReactElement {
  const workspace = useWorkspace();
  return (
    <li className="comment is-pending">
      <div className="comment-body">
        <Reply
          text={keptLines(pending.body)}
          streaming={false}
          folder={folder}
        />
      </div>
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
  const folder = useWorkspaceState((state) =>
    folderOf(entryById(state, session.pageId)?.path ?? ""),
  );
  const { chats, runtimes } = useAgents((state) => state);
  const here = threadChats(chats, threadId);
  const said = thread?.comments ?? [];
  const last = said.at(-1);
  const answered = last?.author.kind === "agent" ? last.author.agent : null;
  const answerer = agentOptions(runtimes).find(
    ({ agent }) => agent.id === answered,
  )?.agent;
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
          <CommentView key={comment.id} comment={comment} folder={folder} />
        ))}
        {[...starting, ...pendingReplies(comments, threadId)].map((pending) => (
          <PendingCommentView
            key={pending.commentId}
            session={session}
            pending={pending}
            folder={folder}
          />
        ))}
        {here.map((chat) => (
          <LiveAnswer
            key={chat.id}
            chat={chat}
            threadId={threadId}
            posted={said}
            folder={folder}
          />
        ))}
      </ol>
      <ThreadChats threadId={threadId} />
      {thread !== undefined && !resolved && canComment && (
        <CommentForm
          label="Reply"
          placeholder="Reply…"
          answerTo={
            last === undefined || answerer === undefined
              ? null
              : {
                  commentId: last.id,
                  label: answerer.name,
                  target: { kind: "agent", id: answerer.id },
                }
          }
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
