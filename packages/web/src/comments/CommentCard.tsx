import "./comments.css";
import { useEffect, useRef } from "react";
import type { KeyboardEvent, ReactElement } from "react";
import type { Rect } from "@conotes/editor";
import { usePageEditor, usePageState } from "../page/PageEditorContext";
import { useNarrowScreen } from "../shell/useNarrowScreen";
import { useEditorFloating } from "../toolbar/useEditorFloating";
import { Icon } from "../ui/icons";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { addComment, agentTarget, showCard } from "./commentActions";
import { CommentForm } from "./CommentForm";
import { isResolved, steppedThread, threadOrder } from "./commentsState";
import type { CommentCard as Card } from "./commentsState";
import { quoteText } from "./quoteText";
import { ResolveButton, ThreadBody } from "./ThreadBody";
import { useAgentReady } from "./useAgentReady";

const cardWidth = 340;
const gap = 20;
const keepOpen = ".comment-highlight, .comment-marker, .comment-count, .bubble";

function strip(left: number, top: number, height: number): Rect {
  return {
    x: left,
    y: top,
    left,
    top,
    right: left,
    bottom: top + height,
    width: 0,
    height,
  };
}

function useCardPlace(
  card: Card,
  sheet: boolean,
): ReturnType<typeof useEditorFloating> {
  const { editor, pane, dock } = usePageEditor();
  const snapshot = usePageState((state) => state.snapshot);
  const prose = pane?.querySelector(".conotes-prose") ?? null;
  const room =
    pane !== null && prose !== null
      ? pane.getBoundingClientRect().right - prose.getBoundingClientRect().right
      : 0;
  const beside = room >= cardWidth + gap * 2;
  const anchorRect = (): Rect | null => {
    const marked =
      card.kind === "thread" ? editor.threadRect(card.threadId) : null;
    const found = marked ?? editor.threadRect("draft");
    if (found !== null) return found;
    const top = pane?.getBoundingClientRect().top ?? 0;
    const right = prose?.getBoundingClientRect().right ?? 0;
    return strip(right - cardWidth, top + gap, 0);
  };
  return useEditorFloating({
    rect: sheet
      ? null
      : () => {
          const anchor = anchorRect();
          if (anchor === null || !beside) return anchor;
          const right = prose?.getBoundingClientRect().right ?? anchor.right;
          return strip(right + gap, anchor.top, anchor.height);
        },
    placement: beside ? "right-start" : "bottom-start",
    fallback: beside ? "bottom-start" : "top-start",
    boundary: pane,
    avoid: dock,
    limitHeight: 520,
    revision: [snapshot?.selection, card],
  });
}

export function CommentCard({
  card,
  canComment,
}: {
  card: Card;
  canComment: boolean;
}): ReactElement {
  const workspace = useWorkspace();
  const { session, editor } = usePageEditor();
  const comments = usePageState((state) => state.comments);
  const agentReady = useAgentReady();
  const sheet = useNarrowScreen();
  const element = useRef<HTMLElement | null>(null);
  const { setFloating, style } = useCardPlace(card, sheet);
  const threadId = card.kind === "thread" ? card.threadId : null;
  const order = threadOrder(comments);
  const thread = comments.threads?.find((item) => item.id === threadId);
  const known =
    thread !== undefined ||
    comments.pending.some((item) => item.threadId === threadId);

  const close = (): void => {
    showCard(session, null);
    editor.focus();
  };

  useEffect(() => {
    if (card.kind === "thread" && !known) showCard(session, null);
  }, [card, known, session]);

  useEffect(() => {
    if (threadId === null) return;
    const marked = session.place.querySelector(
      `[data-thread-id="${CSS.escape(threadId)}"]`,
    );
    marked?.scrollIntoView({ block: sheet ? "center" : "nearest" });
  }, [threadId, session, sheet]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (element.current?.contains(target) === true) return;
      if (target.closest(keepOpen) !== null) return;
      const draft = element.current?.querySelector("textarea")?.value ?? "";
      if (card.kind === "draft" && draft.trim() !== "") return;
      showCard(session, null);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [card, session]);

  const step = (by: 1 | -1): void => {
    const next = steppedThread(comments, threadId, by);
    if (next !== null) showCard(session, { kind: "thread", threadId: next });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };
  const at = threadId === null ? -1 : order.indexOf(threadId);
  const resolved = thread !== undefined && isResolved(comments, thread);

  return (
    <section
      ref={(node) => {
        element.current = node;
        setFloating(sheet ? null : node);
      }}
      className="comment-card"
      data-sheet={sheet}
      data-resolved={resolved}
      role="dialog"
      aria-label={
        card.kind === "draft"
          ? "New comment"
          : `Comment on ${quoteText(thread?.anchor.quote ?? "")}`
      }
      tabIndex={-1}
      style={sheet ? undefined : style}
      onKeyDown={onKeyDown}
    >
      {card.kind === "draft" ? (
        <CommentForm
          label="Comment"
          placeholder="Add a comment…"
          focusKey={1}
          agentReady={agentReady}
          onCancel={close}
          onSubmit={(body, toAgent) => {
            addComment(
              workspace,
              session,
              card.anchor,
              body,
              toAgent ? agentTarget(workspace) : null,
            );
            element.current?.focus();
          }}
        />
      ) : (
        <>
          <header className="comment-card-head">
            {order.length > 1 && at !== -1 && (
              <div className="comment-steps">
                <button
                  type="button"
                  className="button icon"
                  aria-label="Previous comment"
                  title="Previous comment"
                  onClick={() => {
                    step(-1);
                  }}
                >
                  <Icon name="back" />
                </button>
                <span className="comment-step-count">
                  {at + 1} of {order.length}
                </span>
                <button
                  type="button"
                  className="button icon"
                  aria-label="Next comment"
                  title="Next comment"
                  onClick={() => {
                    step(1);
                  }}
                >
                  <Icon name="chevron" />
                </button>
              </div>
            )}
            {resolved && <span className="comment-card-state">Resolved</span>}
            <span className="comment-card-space" />
            {thread !== undefined && canComment && (
              <ResolveButton
                session={session}
                thread={thread}
                resolved={resolved}
              />
            )}
            <button
              type="button"
              className="button icon"
              aria-label="Close comment"
              title="Close"
              onClick={close}
            >
              <Icon name="close" />
            </button>
          </header>
          {threadId !== null && (
            <ThreadBody
              session={session}
              threadId={threadId}
              comments={comments}
              canComment={canComment}
              agentReady={agentReady}
            />
          )}
        </>
      )}
    </section>
  );
}
