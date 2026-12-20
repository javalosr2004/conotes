import type { ReactElement } from "react";
import { serverOriginOf } from "@conotes/protocol";
import type { HomeWorkspace } from "@conotes/protocol";
import { FormError, textOf } from "../accounts/AccountCard";
import { useFormSubmit } from "../accounts/useFormSubmit";
import { Modal } from "../ui/Modal";
import { askHome } from "./homeApi";

export function MoveDialog({
  workspace,
  knownServer,
  onStarted,
  onClose,
}: {
  workspace: HomeWorkspace;
  knownServer: string;
  onStarted: () => void;
  onClose: () => void;
}): ReactElement {
  const { busy, error, onSubmit } = useFormSubmit(async (form) => {
    const typed = textOf(form, "server");
    const server = serverOriginOf(typed);
    if (server === null) return `${typed.trim()} is not a server address`;
    const answer = await askHome("/api/home/moves", {
      workspaceId: workspace.id,
      server,
    });
    if (!answer.ok) return answer.error.message;
    onStarted();
    return null;
  });
  const title = `Move ${workspace.name} to a server`;
  return (
    <Modal label={title} className="is-small" onClose={onClose}>
      <div className="modal-head">
        <h2 className="modal-title">{title}</h2>
      </div>
      <form className="modal-form" onSubmit={onSubmit}>
        <label className="field">
          <span className="field-label">Team server link</span>
          <input
            className="field-input"
            name="server"
            required
            autoFocus
            autoComplete="url"
            inputMode="url"
            placeholder="https://notes.example.com"
            defaultValue={knownServer}
          />
        </label>
        <ul className="home-join-terms" aria-label="What moving means">
          <li>
            Pages, files, comments, history, chats and jobs are copied. Hidden
            and ignored files are not.
          </li>
          <li>Only you can open it there, until you invite people.</li>
          <li>
            Your agents then also work from the server, so whoever controls it
            could start them here. You can change that afterwards.
          </li>
          <li>Webhook links change. Running agents stop.</li>
          <li>
            The folder on this computer stays in sync with the server. Deleting
            a file in one deletes it in the other.
          </li>
        </ul>
        <FormError message={error} />
        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={busy}>
            {busy ? "Starting…" : "Move"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
