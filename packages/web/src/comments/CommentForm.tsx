import type { MentionTarget } from "@conotes/core";
import { useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";
import { useMentionChoices } from "../mentions/mentionChoices";
import type { MentionChoice } from "../mentions/mentionChoices";
import { withMentions } from "../mentions/typedMentions";
import { useTextPicker } from "../menus/useTextPicker";

export interface AnswerTo {
  commentId: string;
  label: string;
  target: MentionTarget;
}

function openingFor(answerTo: AnswerTo | null): string {
  return answerTo === null ? "" : `@${answerTo.label} `;
}

export function CommentForm({
  label,
  placeholder,
  focusKey,
  agentReady,
  answerTo = null,
  onSubmit,
  onCancel,
}: {
  label: string;
  placeholder: string;
  focusKey: number;
  agentReady: boolean | null;
  answerTo?: AnswerTo | null;
  onSubmit: (body: string, toAgent: boolean) => void;
  onCancel: (() => void) | null;
}): ReactElement {
  const [body, setBody] = useState(openingFor(answerTo));
  const [opened, setOpened] = useState(answerTo);
  const [picked, setPicked] = useState<Pick<AnswerTo, "label" | "target">[]>(
    answerTo === null ? [] : [answerTo],
  );
  const field = useRef<HTMLTextAreaElement>(null);
  const opening = openingFor(opened);
  const untouched = body === "" || body === opening;
  const empty = body.trim() === "" || body.trim() === opening.trim();
  const toAnswerer = opened !== null && body.includes(opening.trim());
  if (answerTo?.commentId !== opened?.commentId) {
    setOpened(answerTo);
    if (untouched) {
      setBody(openingFor(answerTo));
      setPicked(answerTo === null ? [] : [answerTo]);
    }
  }
  const mentionable = useMentionChoices();
  const picker = useTextPicker<MentionChoice>(body, setBody, [
    {
      char: "@",
      onlyAtStart: false,
      label: "Mention",
      empty: "No one by that name",
      itemsFor: mentionable,
      replace: (item) => `@${item.label} `,
      onPick: (item) => {
        setPicked((all) => [...all, item]);
      },
    },
  ]);

  useEffect(() => {
    if (focusKey > 0) field.current?.focus();
  }, [focusKey]);

  const submit = (toAgent: boolean): void => {
    if (empty) return;
    onSubmit(withMentions(body.trim(), picked), toAgent);
    setBody("");
    setPicked([]);
  };

  return (
    <form
      className="comment-form"
      onSubmit={(event) => {
        event.preventDefault();
        submit(false);
      }}
    >
      <textarea
        className="field-input"
        ref={field}
        value={body}
        rows={onCancel === null ? 1 : 2}
        aria-label={label}
        placeholder={placeholder}
        onChange={(event) => {
          setBody(event.target.value);
        }}
        onSelect={picker.track}
        onFocus={picker.track}
        onBlur={picker.track}
        onKeyDown={(event) => {
          if (picker.keyDown(event)) return;
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            submit(event.shiftKey && agentReady === true && !toAnswerer);
          } else if (event.key === "Escape" && onCancel !== null) {
            event.preventDefault();
            onCancel();
          }
        }}
      />
      {picker.menu}
      <div className="comment-form-actions" hidden={onCancel === null && empty}>
        {onCancel !== null && (
          <button type="button" className="button" onClick={onCancel}>
            Cancel
          </button>
        )}
        {agentReady !== null && !toAnswerer && (
          <button
            type="button"
            className="button"
            disabled={empty || !agentReady}
            title={agentReady ? "Ctrl or ⌘ Shift Enter" : "No agent is set up"}
            onClick={() => {
              submit(true);
            }}
          >
            Send to agent
          </button>
        )}
        <button type="submit" className="button primary" disabled={empty}>
          Comment
        </button>
      </div>
    </form>
  );
}
