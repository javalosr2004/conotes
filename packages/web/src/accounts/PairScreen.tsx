import { useState } from "react";
import type { ReactElement } from "react";
import { pairingPreviewSchema, workspaceRefSchema } from "@conotes/protocol";
import type { Session } from "@conotes/protocol";
import { askServer } from "./accountApi";
import { AccountCard, FormError, textOf } from "./AccountCard";
import { SignInForm } from "./SignInForm";
import { useFormSubmit } from "./useFormSubmit";
import { usePreview } from "./usePreview";

type Outcome =
  | { kind: "asking" }
  | { kind: "declined" }
  | { kind: "connected"; workspaceId: string; workspaceName: string };

function timeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function PairScreen({
  code,
  session,
  onSession,
  onOpen,
}: {
  code: string;
  session: Session;
  onSession: (session: Session) => void;
  onOpen: (workspaceId: string) => void;
}): ReactElement {
  const signedIn = session.kind === "user";
  const [outcome, setOutcome] = useState<Outcome>({ kind: "asking" });
  const preview = usePreview(
    () => askServer("/api/pairing/preview", { code }, pairingPreviewSchema),
    `${code} ${session.kind}`,
  );
  const { busy, error, onSubmit } = useFormSubmit(async (form) => {
    const workspaceId = textOf(form, "workspace");
    const answer = await askServer(
      "/api/pairing/approve",
      { code, workspaceId },
      workspaceRefSchema,
    );
    if (!answer.ok) return answer.error.message;
    const workspaceName =
      (preview?.ok === true
        ? preview.value.workspaces.find((item) => item.id === workspaceId)?.name
        : undefined) ?? "the workspace";
    setOutcome({ kind: "connected", workspaceId, workspaceName });
    return null;
  });
  if (!signedIn) {
    return (
      <AccountCard
        title="Connect a computer"
        lead="Sign in to approve the computer that asked to connect."
      >
        <SignInForm onSignedIn={onSession} />
      </AccountCard>
    );
  }
  if (outcome.kind === "declined") {
    return (
      <AccountCard
        title="Nothing was connected"
        lead="The code stops working in a few minutes. You can close this tab."
      >
        {null}
      </AccountCard>
    );
  }
  if (outcome.kind === "connected") {
    return (
      <AccountCard
        title="Computer connected"
        lead={`It is copying ${outcome.workspaceName} into a folder there. Its agents now show in the agent picker.`}
      >
        <button
          type="button"
          className="button primary pair-open"
          onClick={() => {
            onOpen(outcome.workspaceId);
          }}
        >
          Open {outcome.workspaceName}
        </button>
      </AccountCard>
    );
  }
  if (preview === null) {
    return (
      <AccountCard title="Connect a computer" lead="Checking the code…">
        {null}
      </AccountCard>
    );
  }
  if (!preview.ok) {
    return (
      <AccountCard title="This code does not work" lead={preview.error.message}>
        <p className="account-foot">Codes last ten minutes and work once.</p>
      </AccountCard>
    );
  }
  const { name, expiresAt, workspaces } = preview.value;
  return (
    <AccountCard
      title={`Connect ${name}?`}
      lead="Only approve a computer you just asked to connect. It must show this code:"
    >
      <p className="pair-code">{code}</p>
      <form className="account-form" onSubmit={onSubmit}>
        <label className="field">
          <span className="field-label">Workspace to copy there</span>
          <select
            className="field-input pair-select"
            name="workspace"
            defaultValue={
              (workspaces.find((item) => !item.private) ?? workspaces[0])?.id
            }
          >
            {workspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>
                {workspace.name}
              </option>
            ))}
          </select>
        </label>
        <ul className="pair-terms">
          <li>Its agents act as you, with your role on each page.</li>
          <li>It gets the pages you can open, and nothing else.</li>
          <li>Remove it any time from Computers in the sidebar.</li>
        </ul>
        <FormError message={error} />
        <button
          type="submit"
          className="button primary"
          disabled={busy || workspaces.length === 0}
        >
          {busy ? "Connecting…" : `Connect ${name}`}
        </button>
      </form>
      <p className="account-foot">
        The code expires at {timeOf(expiresAt)}. Not you?{" "}
        <button
          type="button"
          className="text-button"
          onClick={() => {
            setOutcome({ kind: "declined" });
          }}
        >
          Do not connect
        </button>
      </p>
    </AccountCard>
  );
}
