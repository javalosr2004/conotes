import type { ReactElement } from "react";
import { Modal } from "../ui/Modal";
import { useUi, useWorkspace } from "../workspace/WorkspaceContext";

export function ExternalLink(): ReactElement | null {
  const workspace = useWorkspace();
  const address = useUi((ui) => ui.externalLink);
  if (address === null) return null;
  const close = () => {
    workspace.ui.update((ui) => ({ ...ui, externalLink: null }));
  };
  const title = "Open this link in a new tab?";
  return (
    <Modal label={title} className="is-small" onClose={close}>
      <div className="modal-head">
        <h2 className="modal-title">{title}</h2>
      </div>
      <div
        className="modal-body modal-text"
        dir="ltr"
        style={{ overflowWrap: "anywhere" }}
      >
        {address}
      </div>
      <div className="modal-actions">
        <button type="button" className="button" onClick={close}>
          Cancel
        </button>
        <button
          type="button"
          className="button primary"
          onClick={() => {
            window.open(address, "_blank", "noopener,noreferrer");
            close();
          }}
        >
          Open link
        </button>
      </div>
    </Modal>
  );
}
