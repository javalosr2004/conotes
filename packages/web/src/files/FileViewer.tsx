import "./files.css";
import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import { embeddedUrl } from "@conotes/editor";
import { Icon } from "../ui/icons";
import { Modal } from "../ui/Modal";
import { openDialog } from "../workspace/actions";
import { useWorkspace, useWorkspaceState } from "../workspace/WorkspaceContext";
import { workspaceFileUrl } from "./fileUrl";
import { viewerKind } from "./viewerKind";

function TextFile({ url }: { url: string }): ReactElement {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    fetch(url, { signal: abort.signal })
      .then((response) =>
        response.ok ? response.text() : "This file could not be read.",
      )
      .then(setText)
      .catch(() => undefined);
    return () => {
      abort.abort();
    };
  }, [url]);
  return <pre className="file-text">{text ?? ""}</pre>;
}

export function FileViewer({ path }: { path: string }): ReactElement {
  const workspace = useWorkspace();
  const entry = useWorkspaceState((state) => state.entries.get(path));
  const title = entry?.title ?? path;
  const url = workspaceFileUrl(workspace.place.filesRoot, path, entry?.version);
  const kind = viewerKind(path);
  const close = (): void => {
    openDialog(workspace, null);
  };
  return (
    <Modal label={title} className="file-viewer" onClose={close}>
      <div className="modal-head">
        <h2 className="modal-title">{title}</h2>
        <a
          className="button icon"
          href={url}
          download
          aria-label={`Download ${title}`}
          title="Download"
        >
          <Icon name="down" />
        </a>
        <button
          type="button"
          className="button icon"
          aria-label="Close"
          onClick={close}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="modal-body file-body" data-kind={kind}>
        {kind === "image" && <img src={url} alt={title} />}
        {kind === "frame" && (
          <iframe
            src={embeddedUrl(url)}
            title={title}
            sandbox="allow-scripts"
          />
        )}
        {kind === "text" && <TextFile url={url} />}
        {kind === "none" && (
          <p className="modal-empty">No preview for this kind of file.</p>
        )}
      </div>
    </Modal>
  );
}
