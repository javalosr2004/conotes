import "./share.css";
import "../ui/field.css";
import type { ReactElement } from "react";
import { Icon } from "../ui/icons";
import { Modal } from "../ui/Modal";
import { openDialog } from "../workspace/actions";
import { useWorkspace, useWorkspaceState } from "../workspace/WorkspaceContext";
import { AddPeople } from "./AddPeople";
import { InviteSection } from "./InviteSection";
import { useAccessList } from "./useAccessList";

export function InviteDialog(): ReactElement {
  const workspace = useWorkspace();
  const name = useWorkspaceState((state) => state.name);
  const { list, created } = useAccessList(workspace);
  const close = (): void => {
    openDialog(workspace, null);
  };
  return (
    <Modal label="Invite people" className="share" onClose={close}>
      <div className="modal-head">
        <h2 className="modal-title">Invite people</h2>
        <button
          type="button"
          className="button icon"
          aria-label="Close"
          onClick={close}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="modal-body share-body">
        {list === null ? (
          <p className="modal-empty">Loading who has access…</p>
        ) : (
          <>
            <AddPeople workspaceName={name} list={list} />
            <InviteSection workspaceName={name} list={list} created={created} />
          </>
        )}
      </div>
    </Modal>
  );
}
