import { useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";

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
  const field = useRef<HTMLTextAreaElement>(null);
  const empty = body.trim() === "";

  useEffect(() => {
    if (focusKey > 0) field.current?.focus();
  }, [focusKey]);

  const submit = (toAgent: boolean): void => {
    if (empty) return;
    onSubmit(body.trim(), toAgent);
    setBody("");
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
        ref={field}
        value={body}
        rows={onCancel === null ? 1 : 2}
        aria-label={label}
        placeholder={placeholder}
        onChange={(event) => {
          setBody(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            submit(event.shiftKey && agentReady === true);
          } else if (event.key === "Escape" && onCancel !== null) {
            event.preventDefault();
            onCancel();
          }
        }}
      />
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
