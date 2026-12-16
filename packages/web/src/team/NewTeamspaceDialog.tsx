import type { ReactElement } from "react";
import { workspaceRefSchema } from "@conotes/protocol";
import { askServer } from "../accounts/accountApi";
import { Field, FormError, textOf } from "../accounts/AccountCard";
import { useFormSubmit } from "../accounts/useFormSubmit";
import { Icon } from "../ui/icons";
import { Modal } from "../ui/Modal";
import { openDialog } from "../workspace/actions";
import { useWorkspace } from "../workspace/WorkspaceContext";

export function NewTeamspaceDialog(): ReactElement {
  const workspace = useWorkspace();
  const close = (): void => {
    openDialog(workspace, null);
  };
  const { busy, error, onSubmit } = useFormSubmit(async (form) => {
    const answer = await askServer(
      "/api/workspaces",
      { name: textOf(form, "name") },
      workspaceRefSchema,
    );
    if (!answer.ok) return answer.error.message;
    close();
    workspace.account?.switchTo(answer.value.workspaceId);
    return null;
  });
  return (
    <Modal label="New teamspace" className="small-dialog" onClose={close}>
      <div className="modal-head">
        <h2 className="modal-title">New teamspace</h2>
        <button
          type="button"
          className="button icon"
          aria-label="Close"
          onClick={close}
        >
          <Icon name="close" />
        </button>
      </div>
      <form className="dialog-form" onSubmit={onSubmit}>
        <p className="dialog-lead">
          A teamspace is a workspace you share. Invite people to it from any
          page&apos;s Share button.
        </p>
        <Field label="Name" name="name" autoComplete="off" autoFocus />
        <FormError message={error} />
        <div className="dialog-actions">
          <button type="button" className="button" onClick={close}>
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={busy}>
            Create teamspace
          </button>
        </div>
      </form>
    </Modal>
  );
}
