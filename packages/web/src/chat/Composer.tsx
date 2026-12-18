import type { AgentChoice, ChatContext } from "@conotes/protocol";
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactElement } from "react";
import { agentName, findAgent } from "../agents/agentChoice";
import { signedInUser } from "../workspace/workspaceUser";
import { useTextPicker } from "../menus/useTextPicker";
import { useWorkspaceState } from "../workspace/WorkspaceContext";
import { commandChoices, contextChoices } from "./composerChoices";
import type { ComposerChoice } from "./composerChoices";
import { useAgents } from "../agents/useAgents";
import { Icon } from "../ui/icons";
import { openDialog } from "../workspace/actions";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { ComposerPlaces } from "../places/ComposerPlaces";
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
  const [picked, setPicked] = useState<ChatContext | null>(null);
  const entries = useWorkspaceState((state) => state.entries);
  const [draftId] = useState(() => crypto.randomUUID());
  const area = useRef<HTMLTextAreaElement>(null);
  const shown =
    picked ?? (context !== null && leftOut !== context.pageId ? context : null);
  const commands =
    choice === null ? [] : (findAgent(runtimes, choice)?.agent.commands ?? []);
  const picker = useTextPicker<ComposerChoice>(text, setText, [
    {
      char: "/",
      onlyAtStart: true,
      label: "Commands",
      empty: "No matching command",
      itemsFor: (query) => commandChoices(commands, query),
      replace: (item) => `${item.label} `,
    },
    {
      char: "@",
      onlyAtStart: false,
      label: "Mention a page or agent",
      empty: "No matching page or agent",
      itemsFor: (query) =>
        contextChoices(
          runtimes,
          entries.values(),
          signedInUser(workspace),
          query,
        ),
      replace: () => "",
      onPick: (item) => {
        if (item.kind === "page") {
          setPicked({ pageId: item.pageId, selection: null });
        } else if (item.kind === "agent") {
          onChoose(item.choice);
        }
      },
    },
  ]);
  const name = choice === null ? null : agentName(runtimes, choice);
  const ready = choice !== null || chatId !== null;

  useEffect(() => {
    if (focusKey > 0) area.current?.focus();
  }, [focusKey]);

  const submit = (): void => {
    const message = text.trim();
    if (message === "" || !ready) return;
    send(chatId, choice, message, shown, draftId);
    setText("");
    setPicked(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (picker.keyDown(event)) return;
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
    <ComposerPlaces
      chatId={chatId ?? draftId}
      choice={choice}
      pageId={shown?.pageId ?? null}
    >
      {({ linked, add }) => (
        <form
          className="composer"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {(shown !== null || linked !== null) && (
            <div className="composer-context">
              {shown !== null && (
                <span className="context-chip removable-chip">
                  <ContextLine context={shown} />
                  <button
                    type="button"
                    className="chip-remove"
                    aria-label="Leave the page out of this message"
                    title="Leave out"
                    onClick={() => {
                      if (picked !== null) setPicked(null);
                      else setLeftOut(shown.pageId);
                    }}
                  >
                    <Icon name="close" />
                  </button>
                </span>
              )}
              {linked}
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
            onSelect={picker.track}
            onFocus={picker.track}
            onBlur={picker.track}
          />
          {picker.menu}
          <div className="composer-bar">
            <div className="composer-tools">
              {add}
              <AgentPicker choice={choice} onChoose={onChoose} />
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
      )}
    </ComposerPlaces>
  );
}
