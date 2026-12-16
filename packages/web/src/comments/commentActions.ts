import type { AgentTarget, CommentAnchor } from "@conotes/protocol";
import { defaultChoice } from "../agents/agentChoice";
import type { PageSession } from "../page/pageSession";
import type { Workspace } from "../workspace/workspace";
import type { CommentsState, PendingComment } from "./commentsState";

export function agentTarget(workspace: Workspace): AgentTarget | null {
  const chatId = workspace.side.get().chatId;
  const agents = workspace.agents.state.get();
  if (chatId !== null && agents.chats.has(chatId)) {
    return { kind: "chat", chatId };
  }
  const agent = defaultChoice(agents);
  if (agent === null) return null;
  return { kind: "new", chatId: crypto.randomUUID(), agent };
}

function updateComments(
  session: PageSession,
  change: (comments: CommentsState) => CommentsState,
): void {
  session.state.update((page) => ({
    ...page,
    comments: change(page.comments),
  }));
}

function sendPending(
  workspace: Workspace,
  session: PageSession,
  pending: PendingComment,
): void {
  const common = {
    pageId: session.pageId,
    threadId: pending.threadId,
    commentId: pending.commentId,
    body: pending.body,
    toAgent: pending.toAgent,
  };
  if (pending.anchor === null) {
    workspace.client.send({ type: "comment.reply", ...common });
  } else {
    workspace.client.send({
      type: "comment.create",
      ...common,
      anchor: pending.anchor,
    });
  }
}

function post(
  workspace: Workspace,
  session: PageSession,
  pending: PendingComment,
): void {
  updateComments(session, (comments) => ({
    ...comments,
    pending: [...comments.pending, pending],
  }));
  const target = pending.toAgent;
  if (target?.kind === "new") {
    workspace.side.update((panel) => ({ ...panel, chatId: target.chatId }));
  }
  sendPending(workspace, session, pending);
}

export function addComment(
  workspace: Workspace,
  session: PageSession,
  anchor: CommentAnchor,
  body: string,
  toAgent: AgentTarget | null,
): void {
  post(workspace, session, {
    commentId: crypto.randomUUID(),
    threadId: crypto.randomUUID(),
    anchor,
    body,
    toAgent,
    failed: null,
  });
}

export function replyTo(
  workspace: Workspace,
  session: PageSession,
  threadId: string,
  body: string,
  toAgent: AgentTarget | null,
): void {
  post(workspace, session, {
    commentId: crypto.randomUUID(),
    threadId,
    anchor: null,
    body,
    toAgent,
    failed: null,
  });
}

export function retryComment(
  workspace: Workspace,
  session: PageSession,
  commentId: string,
): void {
  const pending = session.state
    .get()
    .comments.pending.find((item) => item.commentId === commentId);
  if (pending === undefined) return;
  updateComments(session, (comments) => ({
    ...comments,
    pending: comments.pending.map((item) =>
      item.commentId === commentId ? { ...item, failed: null } : item,
    ),
  }));
  sendPending(workspace, session, pending);
}

export function dismissComment(session: PageSession, commentId: string): void {
  updateComments(session, (comments) => ({
    ...comments,
    pending: comments.pending.filter((item) => item.commentId !== commentId),
  }));
}

export function resolveThread(
  workspace: Workspace,
  session: PageSession,
  threadId: string,
  resolved: boolean,
): void {
  updateComments(session, (comments) => ({
    ...comments,
    resolving: new Map(comments.resolving).set(threadId, resolved),
  }));
  if (resolved) session.state.get().editor?.setThread(threadId, null);
  workspace.client.send({
    type: "thread.resolve",
    pageId: session.pageId,
    threadId,
    resolved,
  });
}
