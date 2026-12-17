import type { AgentChoice } from "@conotes/protocol";
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactElement } from "react";
import { agentName } from "../agents/agentChoice";
import { useAgents } from "../agents/useAgents";
import { Icon } from "../ui/icons";
import { openDialog } from "../workspace/actions";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { PlacesChip } from "../places/PlacesChip";
import { AgentPicker } from "./AgentPicker";
import { useChatContext, useSendMessage } from "./chatContext";
import { ContextLine } from "./TriggerView";

export function Composer({
  chatId,
  choice,
  onChoose,
  onStop,
  focusKey,
}: {
  chatId: string | null;
  choice: AgentChoice | null;
  onChoose: (choice: AgentChoice) => void;
  onStop: (() => void) | null;
  focusKey: number;
}): ReactElement {
  const workspace = useWorkspace();
  const runtimes = useAgents((state) => state.runtimes);
  const context = useChatContext();
  const send = useSendMessage();
  const [text, setText] = useState("");
  const [leftOut, setLeftOut] = useState<string | null>(null);
  const [draftId] = useState(() => crypto.randomUUID());
  const area = useRef<HTMLTextAreaElement>(null);
  const withContext = context !== null && leftOut !== context.pageId;
  const name = choice === null ? null : agentName(runtimes, choice);
  const ready = choice !== null || chatId !== null;

  useEffect(() => {
    if (focusKey > 0) area.current?.focus();
  }, [focusKey]);

  const submit = (): void => {
    const message = text.trim();
    if (message === "" || !ready) return;
    send(chatId, choice, message, withContext, draftId);
    setText("");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      submit();
    } else if (event.key === "ArrowUp" && text === "") {
      const waiting = event.currentTarget
        .closest(".chat-view")
        ?.querySelector<HTMLElement>(
          ".prompt-card[data-status='waiting'] button, .prompt-card[data-status='waiting'] input",
        );
      if (waiting) {
        event.preventDefault();
        waiting.focus();
      }
    }
  };

  if (!ready && runtimes.size === 0) {
    return (
      <div className="composer composer-empty">
        <p>No agents yet. Connect a computer to start working with one.</p>
        <button
          type="button"
          className="button"
          onClick={() => {
            openDialog(workspace, { kind: "computers" });
          }}
        >
          <Icon name="computer" />
          Computers
        </button>
      </div>
    );
  }

  return (
    <form
      className="composer"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {context !== null && withContext && (
        <div className="composer-context">
          <ContextLine context={context} />
          <button
            type="button"
            className="button icon"
            aria-label="Leave the page out of this message"
            title="Leave out"
            onClick={() => {
              setLeftOut(context.pageId);
            }}
          >
            <Icon name="close" />
          </button>
        </div>
      )}
      <textarea
        ref={area}
        value={text}
        rows={2}
        aria-label={name === null ? "Message" : `Message ${name}`}
        placeholder={
          chatId === null && name !== null ? `Ask ${name}…` : "Reply…"
        }
        onChange={(event) => {
          setText(event.target.value);
        }}
        onKeyDown={onKeyDown}
      />
      <div className="composer-bar">
        <div className="composer-tools">
          <AgentPicker choice={choice} onChoose={onChoose} />
          <PlacesChip
            chatId={chatId ?? draftId}
            choice={choice}
            pageId={withContext ? context.pageId : null}
          />
        </div>
        {onStop !== null && text.trim() === "" ? (
          <button
            type="button"
            className="button icon send is-stop"
            aria-label="Stop"
            title="Stop"
            onClick={onStop}
          >
            <Icon name="stop" />
          </button>
        ) : (
          <button
            type="submit"
            className="button icon send"
            aria-label="Send"
            title="Send"
            disabled={text.trim() === "" || !ready}
          >
            <Icon name="send" />
          </button>
        )}
      </div>
    </form>
  );
}
