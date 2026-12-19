import { useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";
import { useCommentMentions } from "../mentions/mentionChoices";
import type { MentionChoice } from "../mentions/mentionChoices";
import { withMentions } from "../mentions/typedMentions";
import type { Mentionable } from "../mentions/typedMentions";
import { useTextPicker } from "../menus/useTextPicker";

export interface AnswerTo extends Mentionable {
  commentId: string;
}

function openingFor(answerTo: AnswerTo | null): string {
  return answerTo === null ? "" : `@${answerTo.label} `;
}

export function CommentForm({
  label,
  placeholder,
  focusKey,
  answerTo = null,
  onSubmit,
  onCancel,
}: {
  label: string;
  placeholder: string;
  focusKey: number;
  answerTo?: AnswerTo | null;
  onSubmit: (body: string, chatId: string | null) => void;
  onCancel: (() => void) | null;
}): ReactElement {
  const [body, setBody] = useState(openingFor(answerTo));
  const [opened, setOpened] = useState(answerTo);
  const [picked, setPicked] = useState<Mentionable[]>(
    answerTo === null ? [] : [answerTo],
  );
  const field = useRef<HTMLTextAreaElement>(null);
  const opening = openingFor(opened);
  const untouched = body === "" || body === opening;
  const empty = body.trim() === "" || body.trim() === opening.trim();
  if (answerTo?.commentId !== opened?.commentId) {
    setOpened(answerTo);
    if (untouched) {
      setBody(openingFor(answerTo));
      setPicked(answerTo === null ? [] : [answerTo]);
    }
  }
  const { agents, choices } = useCommentMentions();
  const picker = useTextPicker<MentionChoice>(body, setBody, [
    {
      char: "@",
      onlyAtStart: false,
      label: "Mention",
      empty: "No one by that name",
      itemsFor: choices,
      replace: (item) => `@${item.label} `,
      onPick: (item) => {
        setPicked((all) => [...all, item]);
      },
    },
  ]);

  useEffect(() => {
    if (focusKey > 0) field.current?.focus();
  }, [focusKey]);

  const submit = (): void => {
    if (empty) return;
    const written = withMentions(body.trim(), [...agents, ...picked]);
    onSubmit(written.body, written.chatId);
    setBody("");
    setPicked([]);
  };

  return (
    <form
      className="comment-form"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <textarea
        className="field-input"
        ref={field}
        value={body}
        rows={onCancel === null ? 1 : 2}
        aria-label={label}
        placeholder={
          agents.length > 0
            ? `${placeholder}, or @ an agent…`
            : `${placeholder}…`
        }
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
            submit();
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
        <button type="submit" className="button primary" disabled={empty}>
          Comment
        </button>
      </div>
    </form>
  );
}
