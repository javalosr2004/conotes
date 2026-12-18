import "./share.css";
import "../ui/field.css";
import type { ReactElement } from "react";
import { useStore } from "../state/store";
import { Icon } from "../ui/icons";
import { Modal } from "../ui/Modal";
import { openDialog } from "../workspace/actions";
import { ancestorsOf, entryById } from "../workspace/pageTree";
import { useTree, useWorkspace } from "../workspace/WorkspaceContext";
import { AddPeople } from "./AddPeople";
import { InviteSection } from "./InviteSection";
import { ShareLinks } from "./ShareLinks";
import { SharePeople } from "./SharePeople";
import { useAccessList } from "./useAccessList";

export function ShareDialog({ pageId }: { pageId: string }): ReactElement {
  const workspace = useWorkspace();
  const tree = useTree();
  const { list, created } = useAccessList(workspace);
  const isPrivate = useStore(
    workspace.client.workspaces,
    (items) => items?.find((item) => item.id === workspace.id)?.private ?? true,
  );
  const entry = entryById(tree, pageId);
  const title = entry?.title ?? "this page";
  const ancestors = entry
    ? ancestorsOf(tree, entry.path)
        .reverse()
        .map((item) => item.id)
    : [];
  const close = (): void => {
    openDialog(workspace, null);
  };
  return (
    <Modal label={`Share ${title}`} className="share" onClose={close}>
      <div className="modal-head">
        <h2 className="modal-title">
          Share <span className="share-title">{title}</span>
        </h2>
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
            {!isPrivate && (
              <>
                <SharePeople
                  pageId={pageId}
                  ancestors={ancestors}
                  list={list}
                />
                <AddPeople workspaceName={tree.name} list={list} />
                <InviteSection
                  workspaceName={tree.name}
                  list={list}
                  created={created}
                />
              </>
            )}
            <ShareLinks pageId={pageId} list={list} />
          </>
        )}
      </div>
    </Modal>
  );
}
