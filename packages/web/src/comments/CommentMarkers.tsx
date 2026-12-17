import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import { usePageEditor, usePageState } from "../page/PageEditorContext";
import { Icon } from "../ui/icons";
import { showCard } from "./commentActions";
import { isResolved, openCount, steppedThread } from "./commentsState";
import { quoteText } from "./quoteText";

interface Marker {
  threadId: string;
  top: number;
  replies: number;
  quote: string;
}

const markerHeight = 30;

function focusCard(): void {
  requestAnimationFrame(() => {
    document.querySelector<HTMLElement>(".comment-card")?.focus();
  });
}

export function CommentMarkers({
  page,
}: {
  page: HTMLElement | null;
}): ReactElement | null {
  const { session, editor } = usePageEditor();
  const comments = usePageState((state) => state.comments);
  const selection = usePageState((state) => state.snapshot?.selection);
  const [markers, setMarkers] = useState<Marker[]>([]);
  const card = comments.card;
  const active = card?.kind === "thread" ? card.threadId : null;

  useEffect(() => {
    if (page === null) return;
    const place = (): void => {
      const pageTop = page.getBoundingClientRect().top;
      let below = -Infinity;
      const next: Marker[] = [];
      for (const thread of comments.threads ?? []) {
        if (isResolved(comments, thread) || thread.range === null) continue;
        const rect = editor.threadRect(thread.id);
        if (rect === null) continue;
        const top = Math.max(rect.top - pageTop, below + markerHeight);
        below = top;
        next.push({
          threadId: thread.id,
          top,
          replies: thread.comments.length,
          quote: thread.anchor.quote,
        });
      }
      setMarkers((shown) =>
        JSON.stringify(shown) === JSON.stringify(next) ? shown : next,
      );
    };
    place();
    const watcher = new ResizeObserver(place);
    watcher.observe(session.place);
    return () => {
      watcher.disconnect();
    };
  }, [page, comments, editor, session, selection]);

  if (markers.length === 0) return null;
  return (
    <div className="comment-markers">
      {markers.map((marker) => (
        <button
          key={marker.threadId}
          type="button"
          className="comment-marker"
          data-active={marker.threadId === active}
          style={{ top: marker.top }}
          aria-label={`Comment on ${quoteText(marker.quote)}${marker.replies > 1 ? `, ${String(marker.replies)} comments` : ""}`}
          title={`${marker.replies} ${marker.replies === 1 ? "comment" : "comments"}`}
          onClick={() => {
            showCard(session, { kind: "thread", threadId: marker.threadId });
            focusCard();
          }}
        >
          <Icon name="comment" />
          {marker.replies > 1 && <span>{marker.replies}</span>}
        </button>
      ))}
    </div>
  );
}

export function CommentCount(): ReactElement | null {
  const { session } = usePageEditor();
  const comments = usePageState((state) => state.comments);
  const open = openCount(comments);
  const total = comments.threads?.length ?? 0;
  if (total === 0) return null;
  const card = comments.card;
  const label =
    open === 0
      ? `${total} resolved`
      : `${open} open ${open === 1 ? "comment" : "comments"}`;
  return (
    <button
      type="button"
      className="button comment-count"
      aria-label={`${label}. Show the next one`}
      title="Step through comments"
      onClick={() => {
        const next = steppedThread(
          comments,
          card?.kind === "thread" ? card.threadId : null,
          1,
        );
        if (next === null) return;
        showCard(session, { kind: "thread", threadId: next });
        focusCard();
      }}
    >
      <Icon name="comment" />
      {open === 0 ? label : open}
    </button>
  );
}
