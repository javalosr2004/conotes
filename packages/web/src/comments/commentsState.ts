import type {
  AgentTarget,
  CommentAnchor,
  ServerMessage,
  ThreadView,
} from "@conotes/protocol";

export interface PendingComment {
  commentId: string;
  threadId: string;
  anchor: CommentAnchor | null;
  body: string;
  toAgent: AgentTarget | null;
  failed: string | null;
}

export interface CommentsState {
  threads: readonly ThreadView[] | null;
  pending: readonly PendingComment[];
  resolving: ReadonlyMap<string, boolean>;
}

export const noComments: CommentsState = {
  threads: null,
  pending: [],
  resolving: new Map(),
};

function inPageOrder(threads: readonly ThreadView[]): ThreadView[] {
  const at = (thread: ThreadView): number =>
    thread.range?.from ?? Number.MAX_SAFE_INTEGER;
  return threads.toSorted((a, b) => at(a) - at(b));
}

function landed(state: CommentsState): CommentsState {
  const known = new Set(
    (state.threads ?? []).flatMap((thread) =>
      thread.comments.map((comment) => comment.id),
    ),
  );
  const pending = state.pending.filter((item) => !known.has(item.commentId));
  const resolving = new Map(
    [...state.resolving].filter(
      ([threadId, resolved]) =>
        state.threads?.find((thread) => thread.id === threadId)?.resolved !==
        resolved,
    ),
  );
  return { ...state, pending, resolving };
}

function failed(
  state: CommentsState,
  message: Extract<ServerMessage, { type: "error" }>,
): CommentsState {
  const { id, request } = message;
  if (id === undefined) return state;
  if (request === "comment.create" || request === "comment.reply") {
    return {
      ...state,
      pending: state.pending.map((item) =>
        item.commentId === id ? { ...item, failed: message.message } : item,
      ),
    };
  }
  if (request === "thread.resolve" && state.resolving.has(id)) {
    const resolving = new Map(state.resolving);
    resolving.delete(id);
    return { ...state, resolving };
  }
  return state;
}

export function reduceComments(
  state: CommentsState,
  message: ServerMessage,
): CommentsState {
  if (message.type === "threads.listed") {
    return landed({ ...state, threads: inPageOrder(message.threads) });
  }
  if (message.type === "thread.changed") {
    const others = (state.threads ?? []).filter(
      (thread) => thread.id !== message.thread.id,
    );
    return landed({
      ...state,
      threads: inPageOrder([...others, message.thread]),
    });
  }
  if (message.type === "error") return failed(state, message);
  return state;
}

export function isResolved(state: CommentsState, thread: ThreadView): boolean {
  return state.resolving.get(thread.id) ?? thread.resolved;
}

export function newThreads(state: CommentsState): PendingComment[] {
  const known = new Set((state.threads ?? []).map((thread) => thread.id));
  return state.pending.filter(
    (item) => item.anchor !== null && !known.has(item.threadId),
  );
}

export function pendingReplies(
  state: CommentsState,
  threadId: string,
): PendingComment[] {
  return state.pending.filter(
    (item) => item.threadId === threadId && item.anchor === null,
  );
}
