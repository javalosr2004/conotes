import type { ChatState } from "@conotes/core";
import type { AgentChoice } from "@conotes/protocol";
import { useLayoutEffect, useRef } from "react";
import type { ReactElement, RefObject } from "react";
import type { PendingSend } from "../agents/agentsState";
import { useAgents } from "../agents/useAgents";
import { Icon } from "../ui/icons";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { useChatContext, useSendMessage } from "./chatContext";
import { NoAgent } from "./NoAgent";
import { ContextLine, sameContext } from "./TriggerView";
import { TurnView } from "./TurnView";
import { useAnnouncement } from "./useAnnouncement";

const suggestions = [
  "Summarize this page",
  "Tighten the writing on this page",
  "What is missing from this page?",
];

function Suggestions({ agent }: { agent: AgentChoice | null }): ReactElement {
  const send = useSendMessage();
  const context = useChatContext();
  return (
    <div className="chat-empty">
      <p className="chat-empty-title">What should we work on?</p>
      {context !== null && (
        <ul className="suggestions">
          {suggestions.map((text) => (
            <li key={text}>
              <button
                type="button"
                className="button suggestion"
                disabled={agent === null}
                onClick={() => {
                  send(null, agent, text, context);
                }}
              >
                {text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PendingView({ pending }: { pending: PendingSend }): ReactElement {
  const { agents } = useWorkspace();
  return (
    <div className="turn" data-status="sending">
      <div className="you">
        {pending.context !== null && <ContextLine context={pending.context} />}
        <p className="you-text">{pending.text}</p>
      </div>
      {pending.failed === null ? (
        <p className="turn-status">Sending…</p>
      ) : (
        <div className="turn-status" data-status="failed">
          <span className="turn-error">
            <Icon name="warning" />
            {pending.failed}
          </span>
          <button
            type="button"
            className="button"
            onClick={() => {
              agents.retry(pending.turnId);
            }}
          >
            Retry
          </button>
          <button
            type="button"
            className="button"
            onClick={() => {
              agents.dismiss(pending.turnId);
            }}
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}

function usePinnedScroll(sent: number): {
  scroller: RefObject<HTMLDivElement | null>;
  content: RefObject<HTMLDivElement | null>;
} {
  const pinned = useRef(true);
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const outer = scroller.current;
    const inner = content.current;
    if (outer === null || inner === null) return;
    const stick = (): void => {
      if (pinned.current) outer.scrollTop = outer.scrollHeight;
    };
    const track = (): void => {
      const gap = outer.scrollHeight - outer.scrollTop - outer.clientHeight;
      pinned.current = gap < 32;
    };
    stick();
    const observer = new ResizeObserver(stick);
    observer.observe(inner);
    observer.observe(outer);
    outer.addEventListener("scroll", track, { passive: true });
    return () => {
      observer.disconnect();
      outer.removeEventListener("scroll", track);
    };
  }, []);
  useLayoutEffect(() => {
    pinned.current = true;
    const outer = scroller.current;
    if (outer !== null) outer.scrollTop = outer.scrollHeight;
  }, [sent]);
  return { scroller, content };
}

export function Conversation({
  chatId,
  chat,
  agent,
}: {
  chatId: string | null;
  chat: ChatState | undefined;
  agent: AgentChoice | null;
}): ReactElement {
  const pending = useAgents((state) => state.pending);
  const mine = pending.filter((item) => item.chatId === chatId);
  const turns = chat?.turns ?? [];
  const announcement = useAnnouncement(chat);
  const { scroller, content } = usePinnedScroll(turns.length + mine.length);
  const empty = chatId === null && mine.length === 0;
  return (
    <div ref={scroller} className="conversation">
      <div ref={content} className="conversation-content">
        {empty && (
          <NoAgent>
            <Suggestions agent={agent} />
          </NoAgent>
        )}
        {chatId !== null && chat === undefined && mine.length === 0 && (
          <p className="chat-loading">Opening the chat…</p>
        )}
        {chatId !== null &&
          turns.map((turn, index) => (
            <TurnView
              key={turn.turnId}
              chatId={chatId}
              turn={turn}
              contextShown={!sameContext(turns[index - 1], turn)}
            />
          ))}
        {mine.map((item) => (
          <PendingView key={item.turnId} pending={item} />
        ))}
      </div>
      <p className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}
