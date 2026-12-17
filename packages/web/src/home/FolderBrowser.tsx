import "./folderBrowser.css";
import type { FolderAnswer, FolderListRequest } from "@conotes/protocol";
import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import { FormError } from "../accounts/AccountCard";
import { Icon } from "../ui/icons";
import { Modal } from "../ui/Modal";
import { WorkingDots } from "../ui/WorkingDots";
import { joinPath, shortPath } from "./homePaths";

export interface FolderShortcut {
  label: string;
  path: string | null;
}

export function FolderBrowser({
  title,
  start,
  list,
  shortcuts,
  choose,
  files = false,
  refuse,
  onChoose,
  onClose,
}: {
  title: string;
  start: string | null;
  list: (request: FolderListRequest) => Promise<FolderAnswer>;
  shortcuts: readonly FolderShortcut[];
  choose: string;
  files?: boolean;
  refuse?: (path: string, home: string) => string | null;
  onChoose: (path: string) => Promise<string | null>;
  onClose: () => void;
}): ReactElement {
  const [path, setPath] = useState(start);
  const [hidden, setHidden] = useState(false);
  const [shown, setShown] = useState<{
    path: string | null;
    hidden: boolean;
    answer: FolderAnswer;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void list({ path, hidden, files }).then((answer) => {
      if (current) setShown({ path, hidden, answer });
    });
    return () => {
      current = false;
    };
  }, [list, path, hidden, files]);

  const loading = shown?.path !== path || shown.hidden !== hidden;
  const answer = shown?.answer ?? null;
  const listing = answer?.kind === "listed" ? answer.listing : null;
  const home = listing?.home ?? "";
  const refused =
    listing === null ? null : (refuse?.(listing.path, home) ?? null);
  const go = (next: string | null): void => {
    setProblem(null);
    setPath(next);
  };
  const pick = (chosen: string): void => {
    setBusy(true);
    setProblem(null);
    void onChoose(chosen).then((error) => {
      setBusy(false);
      setProblem(error);
    });
  };

  return (
    <Modal label={title} className="folder-browser" onClose={onClose}>
      <div className="modal-head">
        <h2 className="modal-title">{title}</h2>
        <button
          type="button"
          className="button icon"
          aria-label="Close"
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="folder-bar">
        <button
          type="button"
          className="button icon"
          aria-label="Up one folder"
          title="Up one folder"
          disabled={listing?.parent == null}
          onClick={() => {
            go(listing?.parent ?? null);
          }}
        >
          <Icon name="up" />
        </button>
        <p className="folder-path" aria-live="polite">
          <bdi>{listing === null ? "" : shortPath(listing.path, home)}</bdi>
        </p>
        {shortcuts.map((shortcut) => (
          <button
            key={shortcut.label}
            type="button"
            className="button folder-shortcut"
            aria-pressed={listing !== null && listing.path === shortcut.path}
            onClick={() => {
              go(shortcut.path);
            }}
          >
            {shortcut.label}
          </button>
        ))}
      </div>
      <div className="modal-body folder-body" aria-busy={loading}>
        {answer === null ? (
          <div className="folder-note">
            <WorkingDots />
          </div>
        ) : answer.kind === "failed" ? (
          <div className="folder-note">
            <p>{answer.message}</p>
            <button
              type="button"
              className="button"
              onClick={() => {
                go(null);
              }}
            >
              Go to your home folder
            </button>
          </div>
        ) : answer.listing.entries.length === 0 ? (
          <p className="folder-note">
            {files ? "Nothing in here" : "No folders in here"}
          </p>
        ) : (
          <ul className="folder-list" aria-label={files ? "Files" : "Folders"}>
            {answer.listing.entries.map((entry) => (
              <li key={entry.name}>
                <button
                  type="button"
                  className="folder-row"
                  disabled={busy}
                  onClick={() => {
                    const next = joinPath(answer.listing.path, entry.name);
                    if (entry.kind === "file") pick(next);
                    else go(next);
                  }}
                >
                  <Icon name={entry.kind} />
                  <span className="folder-name">{entry.name}</span>
                  {entry.link && <span className="folder-link">Link</span>}
                  {entry.kind === "folder" && <Icon name="chevron" />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="folder-foot">
        <label className="folder-hidden">
          <input
            type="checkbox"
            checked={hidden}
            onChange={(event) => {
              setHidden(event.currentTarget.checked);
            }}
          />
          {files ? "Show hidden" : "Show hidden folders"}
        </label>
        <FormError message={problem} />
        {!files && refused !== null && (
          <p className="folder-refused" id="folder-refused">
            {refused}
          </p>
        )}
        {!files && (
          <button
            type="button"
            className="button primary"
            aria-describedby={refused === null ? undefined : "folder-refused"}
            disabled={listing === null || loading || busy || refused !== null}
            onClick={() => {
              if (listing !== null) pick(listing.path);
            }}
          >
            {choose}
          </button>
        )}
      </div>
    </Modal>
  );
}
