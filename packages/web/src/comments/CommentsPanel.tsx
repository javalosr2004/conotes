import "./comments.css";
import { useEffect } from "react";
import type { ReactElement } from "react";
import { agentOptions } from "../agents/agentChoice";
import { useAgents } from "../agents/useAgents";
import type { PageSession } from "../page/pageSession";
import { useSide } from "../side/useSide";
import { useStore } from "../state/store";
import {
  usePageSession,
  useTabs,
  useWorkspace,
} from "../workspace/WorkspaceContext";
import { addComment, agentTarget } from "./commentActions";
import { CommentForm } from "./CommentForm";
import { isResolved, newThreads, pendingReplies } from "./commentsState";
import { PendingCommentView, ThreadCard } from "./ThreadCard";

function PageComments({ session }: { session: PageSession }): ReactElement {
  const workspace = useWorkspace();
  const comments = useStore(session.state, (page) => page.comments);
  const editor = useStore(session.state, (page) => page.editor);
  const draft = useSide((panel) =>
    panel.draftThread?.pageId === session.pageId ? panel.draftThread : null,
  );
  const activeThread = useSide((panel) => panel.activeThread);
  const focus = useSide((panel) => panel.focus);
  const runtimes = useAgents((state) => state.runtimes);
  const agentReady =
    workspace.account?.session.kind === "guest"
      ? null
      : agentOptions(runtimes).length > 0;
  const threads = comments.threads ?? [];
  const open = threads.filter((thread) => !isResolved(comments, thread));
  const resolved = threads.filter((thread) => isResolved(comments, thread));
  const starting = newThreads(comments);

  useEffect(() => {
    editor?.setActiveThread(activeThread);
  }, [editor, activeThread]);

  const activate = (threadId: string): void => {
    workspace.side.update((panel) => ({ ...panel, activeThread: threadId }));
  };
  const card = (thread: (typeof threads)[number]): ReactElement => (
    <ThreadCard
      key={thread.id}
      session={session}
      thread={thread}
      resolved={isResolved(comments, thread)}
      replies={pendingReplies(comments, thread.id)}
      active={thread.id === activeThread}
      agentReady={agentReady}
      onActivate={() => {
        activate(thread.id);
      }}
    />
  );

  return (
    <div className="comments-scroll">
      {draft !== null && (
        <section className="thread is-new" aria-label="New comment">
          <p className="thread-quote">“{draft.anchor.quote}”</p>
          <CommentForm
            label="Comment"
            placeholder="Add a comment…"
            focusKey={focus}
            agentReady={agentReady}
            onCancel={() => {
              workspace.side.update((panel) => ({
                ...panel,
                draftThread: null,
              }));
            }}
            onSubmit={(body, toAgent) => {
              document.getElementById("side-tab-comments")?.focus();
              addComment(
                workspace,
                session,
                draft.anchor,
                body,
                toAgent ? agentTarget(workspace) : null,
              );
              workspace.side.update((panel) => ({
                ...panel,
                draftThread: null,
              }));
            }}
          />
        </section>
      )}
      {starting.map((pending) => (
        <section key={pending.commentId} className="thread is-new">
          <p className="thread-quote">“{pending.anchor?.quote}”</p>
          <ol className="thread-comments">
            <PendingCommentView session={session} pending={pending} />
          </ol>
        </section>
      ))}
      {open.map(card)}
      {open.length === 0 && starting.length === 0 && draft === null && (
        <p className="comments-empty">
          No comments on this page. Select text and choose Comment to start one.
        </p>
      )}
      {resolved.length > 0 && (
        <details className="resolved">
          <summary>Resolved ({resolved.length})</summary>
          {resolved.map(card)}
        </details>
      )}
    </div>
  );
}

export function CommentsPanel(): ReactElement {
  const active = useTabs((tabs) => tabs.active);
  const session = usePageSession(active ?? "");
  if (session === undefined) {
    return <p className="comments-empty">Open a page to see its comments.</p>;
  }
  return <PageComments key={session.pageId} session={session} />;
}
