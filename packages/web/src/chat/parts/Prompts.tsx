import type { PermissionPart, QuestionPart } from "@conotes/core";
import { useState } from "react";
import type { KeyboardEvent, ReactElement } from "react";
import { Icon } from "../../ui/icons";

function chooseByKey(
  event: KeyboardEvent<HTMLElement>,
  count: number,
  choose: (index: number) => void,
): void {
  if (event.target instanceof HTMLInputElement) return;
  const index = Number(event.key) - 1;
  if (Number.isInteger(index) && index >= 0 && index < count) {
    event.preventDefault();
    choose(index);
    return;
  }
  const step =
    event.key === "ArrowRight" || event.key === "ArrowDown"
      ? 1
      : event.key === "ArrowLeft" || event.key === "ArrowUp"
        ? -1
        : 0;
  if (step === 0) return;
  const buttons = [
    ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
      ".prompt-options button",
    ),
  ];
  const at = buttons.findIndex((button) => button === document.activeElement);
  if (at === -1) return;
  event.preventDefault();
  buttons[(at + step + buttons.length) % buttons.length]?.focus();
}

function Choices({
  labels,
  primary,
  onChoose,
}: {
  labels: readonly string[];
  primary: (index: number) => boolean;
  onChoose: (index: number) => void;
}): ReactElement {
  return (
    <div className="prompt-options" role="group" aria-label="Answers">
      {labels.map((label, index) => (
        <button
          key={label}
          type="button"
          className={
            primary(index) ? "button answer is-primary" : "button answer"
          }
          aria-keyshortcuts={String(index + 1)}
          onClick={() => {
            onChoose(index);
          }}
        >
          {label}
          {labels.length > 1 && index < 9 && (
            <kbd aria-hidden="true">{index + 1}</kbd>
          )}
        </button>
      ))}
    </div>
  );
}

export function PermissionPrompt({
  part,
  agent,
  onAnswer,
}: {
  part: PermissionPart;
  agent: string;
  onAnswer: (optionId: string) => void;
}): ReactElement {
  const chosen = part.options.find(
    (option) => option.optionId === part.optionId,
  );
  const choose = (index: number): void => {
    const option = part.options[index];
    if (option !== undefined) onAnswer(option.optionId);
  };
  return (
    <section
      className="prompt-card"
      data-status={part.status}
      aria-label={`${agent} asks: ${part.title}`}
      onKeyDown={(event) => {
        if (part.status === "waiting") {
          chooseByKey(event, part.options.length, choose);
        }
      }}
    >
      <p className="prompt-title">
        <Icon name="warning" />
        <span>
          {agent} wants to <strong>{part.title}</strong>
        </span>
      </p>
      {part.status === "waiting" && (
        <Choices
          labels={part.options.map((option) => option.name)}
          primary={(index) => part.options[index]?.kind === "allow_once"}
          onChoose={choose}
        />
      )}
      {part.status === "answered" && (
        <p className="prompt-answer">{chosen?.name ?? "Answered"}</p>
      )}
      {part.status === "expired" && (
        <p className="prompt-answer">The turn ended before an answer.</p>
      )}
    </section>
  );
}

export function QuestionPrompt({
  part,
  agent,
  onAnswer,
}: {
  part: QuestionPart;
  agent: string;
  onAnswer: (answer: string) => void;
}): ReactElement {
  const [draft, setDraft] = useState("");
  const choices = part.choices ?? [];
  const choose = (index: number): void => {
    const choice = choices[index];
    if (choice !== undefined) onAnswer(choice);
  };
  return (
    <section
      className="prompt-card"
      data-status={part.status}
      aria-label={`${agent} asks: ${part.text}`}
      onKeyDown={(event) => {
        if (part.status === "waiting") {
          chooseByKey(event, choices.length, choose);
        }
      }}
    >
      <p className="prompt-title">
        <Icon name="chat" />
        <span>{part.text}</span>
      </p>
      {part.status === "waiting" && (
        <>
          {choices.length > 0 && (
            <Choices labels={choices} primary={() => false} onChoose={choose} />
          )}
          <form
            className="prompt-reply"
            onSubmit={(event) => {
              event.preventDefault();
              if (draft.trim() !== "") onAnswer(draft.trim());
            }}
          >
            <input
              className="field-input is-small"
              value={draft}
              aria-label={`Answer ${agent}`}
              placeholder={choices.length > 0 ? "Or write an answer" : "Answer"}
              onChange={(event) => {
                setDraft(event.target.value);
              }}
            />
            <button
              type="submit"
              className="button outlined"
              disabled={draft.trim() === ""}
            >
              Answer
            </button>
          </form>
        </>
      )}
      {part.status === "answered" && (
        <p className="prompt-answer">{part.answer}</p>
      )}
      {part.status === "expired" && (
        <p className="prompt-answer">The turn ended before an answer.</p>
      )}
    </section>
  );
}
