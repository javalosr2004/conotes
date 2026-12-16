import "./history.css";
import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import { DocPreview } from "../page/DocPreview";
import type { PageState } from "../page/pageState";
import { useStore } from "../state/store";
import type { Store } from "../state/store";
import { Icon } from "../ui/icons";
import { Modal } from "../ui/Modal";
import { openDialog } from "../workspace/actions";
import { folderOf } from "../workspace/pageTree";
import { useEntryById, useWorkspace } from "../workspace/WorkspaceContext";
import { versionAuthor, versionTime } from "./versionLabel";

export function HistoryDialog({
  pageId,
  store,
}: {
  pageId: string;
  store: Store<PageState>;
}): ReactElement {
  const workspace = useWorkspace();
  const entry = useEntryById(pageId);
  const page = useStore(store, (state) => state);
  const [chosen, setChosen] = useState<string | null>(null);
  const versions = page.history ?? [];
  const selected = chosen ?? versions[0]?.id ?? null;
  const preview = page.preview?.versionId === selected ? page.preview : null;

  useEffect(() => {
    workspace.client.send({ type: "history.list", pageId });
  }, [workspace, pageId]);

  useEffect(() => {
    if (selected !== null) {
      workspace.client.send({
        type: "history.preview",
        pageId,
        versionId: selected,
      });
    }
  }, [workspace, pageId, selected]);

  const close = (): void => {
    openDialog(workspace, null);
  };
  const now = new Date();

  return (
    <Modal label="Version history" className="history" onClose={close}>
      <div className="modal-head">
        <h2 className="modal-title">Version history</h2>
        <button
          type="button"
          className="button icon"
          aria-label="Close"
          onClick={close}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="history-body">
        <div className="history-list-wrap">
          {page.history !== null && versions.length === 0 && (
            <p className="modal-empty">No saved versions yet.</p>
          )}
          <ol className="history-list" aria-label="Versions">
            {versions.map((version) => (
              <li key={version.id}>
                <button
                  type="button"
                  className="history-version"
                  aria-pressed={version.id === selected}
                  onClick={() => {
                    setChosen(version.id);
                  }}
                >
                  <span className="history-time">
                    {versionTime(version, now)}
                  </span>
                  <span className="history-author">
                    {versionAuthor(version)}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>
        <section
          className="history-preview"
          aria-label="Preview"
          aria-busy={preview === null}
        >
          {preview !== null && (
            <>
              <h3 className="history-preview-title">
                {entry?.title ?? "Untitled"}
              </h3>
              <DocPreview
                doc={preview.doc}
                folder={folderOf(entry?.path ?? "")}
              />
            </>
          )}
        </section>
      </div>
      <div className="history-foot">
        <p className="history-note">
          Restoring keeps the current page as a version.
        </p>
        <button
          type="button"
          className="button primary"
          disabled={preview === null}
          onClick={() => {
            if (selected === null) return;
            workspace.client.send({
              type: "history.restore",
              pageId,
              versionId: selected,
            });
            close();
          }}
        >
          <Icon name="restore" />
          Restore this version
        </button>
      </div>
    </Modal>
  );
}
