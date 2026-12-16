import type { ReactElement } from "react";
import { Icon } from "../ui/icons";
import type { IconName } from "../ui/icons";
import { Modal } from "../ui/Modal";
import { openDialog, restoreFromTrash } from "../workspace/actions";
import { useWorkspace, useWorkspaceState } from "../workspace/WorkspaceContext";

function trashIcon(path: string): IconName {
  if (/\.(html?|svg)$/i.test(path)) return "artifact";
  return /\.md$/i.test(path) || !/\.[^/]+$/.test(path) ? "page" : "file";
}

export function TrashDialog(): ReactElement {
  const workspace = useWorkspace();
  const items = useWorkspaceState((state) => state.trash);
  const close = (): void => {
    openDialog(workspace, null);
  };
  return (
    <Modal label="Trash" className="trash" onClose={close}>
      <div className="modal-head">
        <h2 className="modal-title">Trash</h2>
        <button
          type="button"
          className="button icon"
          aria-label="Close"
          onClick={close}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="modal-body">
        {items !== null && items.length === 0 && (
          <p className="modal-empty">Trash is empty.</p>
        )}
        <ul className="trash-list" aria-label="Deleted pages and files">
          {(items ?? []).map((item) => (
            <li key={item.id} className="trash-item">
              <Icon name={trashIcon(item.path)} />
              <span className="trash-name">
                <span>{item.title}</span>
                <small>{item.path}</small>
              </span>
              <button
                type="button"
                className="button"
                onClick={() => {
                  restoreFromTrash(workspace, item.id);
                }}
              >
                Restore
                <span className="visually-hidden"> {item.title}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
