import "./serverUpdate.css";
import { useCallback, useEffect, useState } from "react";
import type { ReactElement } from "react";
import type { ServerUpdate } from "@conotes/protocol";
import { FormError } from "../accounts/AccountCard";
import { Icon } from "../ui/icons";
import { Modal } from "../ui/Modal";
import { openDialog } from "../workspace/actions";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { checkForUpdate, startUpdate, waitForRestart } from "./serverUpdateApi";

type Step = "idle" | "installing" | "restarting";

function summaryOf(update: ServerUpdate): string {
  switch (update.state) {
    case "current":
      return `This server runs CoNotes ${update.running}, the newest version.`;
    case "unknown":
      return `This server runs CoNotes ${update.running}. It could not reach npm to look for a newer version.`;
    case "available":
      return `CoNotes ${update.latest} is out. This server runs ${update.running}.`;
    case "needs-image":
      return `CoNotes ${update.latest} needs a newer Node.js than this server's image has. Pull the new image where you host the server, such as with docker compose pull.`;
    case "failed":
      return `CoNotes ${update.latest} did not start on this server, so it went back to ${update.running}. The server's logs say why.`;
  }
}

function UpdateButton({
  update,
  step,
  onUpdate,
}: {
  update: ServerUpdate;
  step: Step;
  onUpdate: (version: string) => void;
}): ReactElement | null {
  if (update.state !== "available" && update.state !== "failed") return null;
  const { latest } = update;
  return (
    <button
      type="button"
      className="button primary"
      disabled={step !== "idle"}
      onClick={() => {
        onUpdate(latest);
      }}
    >
      {step === "installing"
        ? "Downloading…"
        : step === "restarting"
          ? "Restarting…"
          : update.state === "failed"
            ? "Try again"
            : `Update to ${latest}`}
    </button>
  );
}

export function ServerUpdateDialog({
  update: first,
}: {
  update: ServerUpdate;
}): ReactElement {
  const workspace = useWorkspace();
  const [update, setUpdate] = useState(first);
  const [step, setStep] = useState<Step>("idle");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const checked = useCallback((found: ServerUpdate | null): void => {
    setChecking(false);
    if (found === null) setError("Could not check for updates. Try again.");
    else setUpdate(found);
  }, []);
  useEffect(() => {
    void checkForUpdate().then(checked);
  }, [checked]);
  const close = (): void => {
    openDialog(workspace, null);
  };
  const onUpdate = (version: string): void => {
    setStep("installing");
    setError(null);
    void (async () => {
      const started = await startUpdate(version);
      if (!started.ok) {
        setStep("idle");
        setError(started.error.message);
        return;
      }
      setStep("restarting");
      const after = await waitForRestart(version);
      if (after?.running === version) {
        window.location.reload();
        return;
      }
      setStep("idle");
      if (after === null) {
        setError("The server has not come back. Check its logs.");
      } else {
        setUpdate(after);
      }
    })();
  };
  return (
    <Modal label="CoNotes updates" className="update-dialog" onClose={close}>
      <div className="modal-head">
        <h2 className="modal-title">CoNotes updates</h2>
        <button
          type="button"
          className="button icon"
          aria-label="Close"
          onClick={close}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="update-body">
        <p role="status">
          {checking && update.state !== "available"
            ? "Checking for updates…"
            : summaryOf(update)}
        </p>
        {(update.state === "available" || update.state === "failed") && (
          <p className="update-note">
            {step === "restarting"
              ? "The server is restarting. This page reloads once it is back."
              : "Updating backs up the server's data, then restarts the server. Everyone sees Reconnecting for a few seconds."}
          </p>
        )}
        <FormError message={error} />
        <div className="update-actions">
          <button
            type="button"
            className="button"
            disabled={checking || step !== "idle"}
            onClick={() => {
              setChecking(true);
              setError(null);
              void checkForUpdate().then(checked);
            }}
          >
            {checking ? "Checking…" : "Check again"}
          </button>
          <UpdateButton update={update} step={step} onUpdate={onUpdate} />
        </div>
      </div>
    </Modal>
  );
}
