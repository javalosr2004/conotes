import { useState } from "react";
import type { ReactElement } from "react";
import { pairingApprovedSchema, pairingPreviewSchema } from "@conotes/protocol";
import type { PairingPreview, Session } from "@conotes/protocol";
import { askServer } from "./accountApi";
import { AccountCard, FormError } from "./AccountCard";
import { SignInForm } from "./SignInForm";
import { useFormSubmit } from "./useFormSubmit";
import { usePreview } from "./usePreview";

type Workspaces = PairingPreview["workspaces"];

type Outcome =
  | { kind: "asking" }
  | { kind: "declined" }
  | { kind: "moving"; workspaceName: string }
  | { kind: "connected"; workspaces: Workspaces };

function timeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

function sharedFirst(workspaces: Workspaces): Workspaces[number] | undefined {
  return workspaces.find((item) => !item.private) ?? workspaces[0];
}

function reconnecting(workspaces: Workspaces): string | null {
  const known = workspaces.filter(({ reconnects }) => reconnects !== null);
  if (known.length === 0) return null;
  const list = new Intl.ListFormat("en");
  const names = new Set(known.flatMap(({ reconnects }) => reconnects ?? []));
  const places = known.map(({ name }) => name);
  return `Choosing ${list.format(places)} reconnects ${list.format(names)}, which you had there before.`;
}

function WorkspaceChoice({
  workspaces,
  several,
}: {
  workspaces: Workspaces;
  several: boolean;
}): ReactElement {
  if (several) {
    return (
      <fieldset className="pair-workspaces">
        <legend className="field-label">Workspaces to copy there</legend>
        {workspaces.map((workspace) => (
          <label key={workspace.id} className="choice">
            <input
              type="checkbox"
              name="workspace"
              value={workspace.id}
              defaultChecked
            />
            <span>{workspace.name}</span>
          </label>
        ))}
      </fieldset>
    );
  }
  return (
    <label className="field">
      <span className="field-label">Workspace to copy there</span>
      <select
        className="field-input"
        name="workspace"
        defaultValue={sharedFirst(workspaces)?.id}
      >
        {workspaces.map((workspace) => (
          <option key={workspace.id} value={workspace.id}>
            {workspace.name}
          </option>
        ))}
      </select>
    </label>
  );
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
    const moving = preview?.ok === true ? preview.value.moving : null;
    const workspaceIds = form.getAll("workspace").map(String);
    if (moving === null && workspaceIds.length === 0) {
      return "Choose at least one workspace";
    }
    const answer = await askServer(
      "/api/pairing/approve",
      { code, workspaceIds },
      pairingApprovedSchema,
    );
    if (!answer.ok) return answer.error.message;
    if (moving !== null) {
      setOutcome({ kind: "moving", workspaceName: moving });
      return null;
    }
    const offered = preview?.ok === true ? preview.value.workspaces : [];
    setOutcome({
      kind: "connected",
      workspaces: offered.filter((item) => workspaceIds.includes(item.id)),
    });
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
        title="Nothing was approved"
        lead="The code stops working in a few minutes. You can close this tab."
      >
        {null}
      </AccountCard>
    );
  }
  if (outcome.kind === "moving") {
    return (
      <AccountCard
        title={`Moving ${outcome.workspaceName} here`}
        lead="CoNotes on your computer shows how far it is, with a link to open it when it is done. You can close this tab."
      >
        {null}
      </AccountCard>
    );
  }
  if (outcome.kind === "connected") {
    const first = sharedFirst(outcome.workspaces);
    const copied =
      outcome.workspaces.length === 1
        ? `${first?.name ?? "the workspace"} into a folder there`
        : `${String(outcome.workspaces.length)} workspaces into folders there`;
    return (
      <AccountCard
        title="Computer connected"
        lead={`It is copying ${copied}. If you chose to use its agents here too, they show in the agent picker.`}
      >
        {first !== undefined && (
          <button
            type="button"
            className="button primary pair-open"
            onClick={() => {
              onOpen(first.id);
            }}
          >
            Open {first.name}
          </button>
        )}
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
  const { name, expiresAt, moving, several, workspaces } = preview.value;
  if (moving === null && several && workspaces.length === 0) {
    return (
      <AccountCard
        title="Nothing left to connect"
        lead={`${name} already has every workspace you can open here. You can close this tab.`}
      >
        {null}
      </AccountCard>
    );
  }
  const reconnects = moving === null ? reconnecting(workspaces) : null;
  return (
    <AccountCard
      title={
        moving === null ? `Connect ${name}?` : `Move ${moving} to this server?`
      }
      lead={
        moving === null
          ? "Only approve a computer you just asked to connect. It must show this code:"
          : `Only approve a move you just started on ${name}. It must show this code:`
      }
    >
      <p className="pair-code">{code}</p>
      {reconnects !== null && <p className="pair-reconnects">{reconnects}</p>}
      <form className="account-form" onSubmit={onSubmit}>
        {moving === null ? (
          <>
            <WorkspaceChoice workspaces={workspaces} several={several} />
            <ul className="pair-terms">
              <li>Its agents act as you, with your role on each page.</li>
              <li>It gets the pages you can open, and nothing else.</li>
              <li>Remove it any time from Computers in the sidebar.</li>
            </ul>
          </>
        ) : (
          <ul className="pair-terms">
            <li>It becomes a teamspace that only you can open.</li>
            <li>Invite people to it once it is here.</li>
            <li>Its comments, chats and jobs become yours here.</li>
          </ul>
        )}
        <FormError message={error} />
        <button
          type="submit"
          className="button primary"
          disabled={busy || (moving === null && workspaces.length === 0)}
        >
          {moving !== null
            ? busy
              ? "Starting…"
              : `Move ${moving} here`
            : busy
              ? "Connecting…"
              : `Connect ${name}`}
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
          {moving === null ? "Do not connect" : "Do not move it"}
        </button>
      </p>
    </AccountCard>
  );
}
