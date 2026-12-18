import { useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";
import { useMentionChoices } from "../mentions/mentionChoices";
import type { MentionChoice } from "../mentions/mentionChoices";
import { withMentions } from "../mentions/typedMentions";
import { useTextPicker } from "../menus/useTextPicker";

export function CommentForm({
  label,
  placeholder,
  focusKey,
  agentReady,
  onSubmit,
  onCancel,
}: {
  label: string;
  placeholder: string;
  focusKey: number;
  agentReady: boolean | null;
  onSubmit: (body: string, toAgent: boolean) => void;
  onCancel: (() => void) | null;
}): ReactElement {
  const [body, setBody] = useState("");
  const [picked, setPicked] = useState<MentionChoice[]>([]);
  const field = useRef<HTMLTextAreaElement>(null);
  const empty = body.trim() === "";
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
            submit(event.shiftKey && agentReady === true);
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
        {agentReady !== null && (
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
