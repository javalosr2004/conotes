import "../settings/computers.css";
import "./serverUpdate.css";
import { useState } from "react";
import type { ReactElement } from "react";
import { serverRulesSchema } from "@conotes/protocol";
import type { ServerRules } from "@conotes/protocol";
import { FormError } from "../accounts/AccountCard";
import { askServer } from "../accounts/accountApi";
import { Icon } from "../ui/icons";
import { Modal } from "../ui/Modal";
import { openDialog } from "../workspace/actions";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { rulesPath } from "./serverUpdateApi";

export function ServerRulesDialog({
  rules: first,
}: {
  rules: ServerRules;
}): ReactElement {
  const workspace = useWorkspace();
  const [rules, setRules] = useState(first);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = (): void => {
    openDialog(workspace, null);
  };
  const save = async (change: ServerRules): Promise<void> => {
    setBusy(true);
    const answer = await askServer(rulesPath, change, serverRulesSchema);
    setError(answer.ok ? null : answer.error.message);
    if (answer.ok) setRules(answer.value);
    setBusy(false);
  };
  return (
    <Modal label="Server settings" className="update-dialog" onClose={close}>
      <div className="modal-head">
        <h2 className="modal-title">Server settings</h2>
        <button
          type="button"
          className="button icon"
          aria-label="Close"
          onClick={close}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="update-body">
        <label className="runtime-share server-rule">
          <span>
            <span className="permission-label">Allow remote agents</span>
            <span className="permission-detail">
              People may use their agents from this website and their phones,
              and share them. Each person still chooses on their own computer.
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            aria-label="Allow remote agents"
            checked={rules.remoteAgents}
            disabled={busy}
            onChange={(event) => {
              void save({ remoteAgents: event.target.checked });
            }}
          />
        </label>
        <p className="update-note">
          Turning this off stops agents working remotely now. From then on
          everyone&apos;s agents work only in CoNotes on their own computer.
          Turning it on again switches nobody back.
        </p>
        <FormError message={error} />
      </div>
    </Modal>
  );
}
