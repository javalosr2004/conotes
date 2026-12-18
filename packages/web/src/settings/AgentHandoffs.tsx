import { useState } from "react";
import type { ReactElement } from "react";
import { agentHandoffsSchema } from "@conotes/protocol";

export const handoffsDetail =
  "How many agent turns agents may start from one thing you did. At 0, only people start agents.";

export function AgentHandoffs({
  value,
  disabled = false,
  onSave,
}: {
  value: number;
  disabled?: boolean;
  onSave: (agentHandoffs: number) => void;
}): ReactElement {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (): void => {
    if (draft === null) return;
    const parsed = agentHandoffsSchema.safeParse(Number(draft));
    setDraft(null);
    if (draft.trim() !== "" && parsed.success && parsed.data !== value) {
      onSave(parsed.data);
    }
  };
  return (
    <label className="runtime-share agent-handoffs">
      <span>
        <span className="permission-label">Agent handoffs</span>
        <span className="permission-detail">{handoffsDetail}</span>
      </span>
      <input
        className="field-input is-small"
        type="number"
        min={0}
        max={50}
        step={1}
        inputMode="numeric"
        disabled={disabled}
        value={draft ?? String(value)}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
      />
    </label>
  );
}
