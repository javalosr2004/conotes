import "./history.css";
import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import { DocPreview } from "../page/DocPreview";
import type { PageSession } from "../page/pageSession";
import { useStore } from "../state/store";
import { Icon } from "../ui/icons";
import { Modal } from "../ui/Modal";
import { openDialog } from "../workspace/actions";
import { folderOf } from "../workspace/pageTree";
import { useEntryById, useWorkspace } from "../workspace/WorkspaceContext";
import { versionNote, versionTime } from "./versionLabel";

export function HistoryDialog({
  session,
}: {
  session: PageSession;
}): ReactElement {
  const workspace = useWorkspace();
  const { pageId } = session;
  const entry = useEntryById(pageId);
  const history = useStore(session.state, (state) => state.history);
  const shown = useStore(session.state, (state) => state.preview);
  const [chosen, setChosen] = useState<string | null>(null);
  const versions = history ?? [];
  const selected = chosen ?? versions[0]?.id ?? null;
  const preview = shown?.entryId === selected ? shown : null;

  useEffect(() => {
    workspace.client.send({ type: "history.list", pageId });
  }, [workspace, pageId]);

  useEffect(() => {
    if (selected === null) return;
    workspace.client.send({ type: "history.read", pageId, entryId: selected });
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
          {history !== null && versions.length === 0 && (
            <p className="modal-empty">
              No versions yet. One is kept after a few quiet minutes.
            </p>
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
                  <span className="history-author">{versionNote(version)}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
        <section
          className="history-preview"
          aria-label="Preview"
          tabIndex={0}
          aria-busy={selected !== null && preview === null}
        >
          {preview !== null && (
            <DocPreview
              doc={preview.doc}
              title={entry?.title ?? "Untitled"}
              folder={folderOf(entry?.path ?? "")}
            />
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
              entryId: selected,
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
