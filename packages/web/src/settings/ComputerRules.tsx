import type { RuntimeSummary } from "@conotes/protocol";
import { useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";
import { Modal } from "../ui/Modal";
import { useWorkspace } from "../workspace/WorkspaceContext";

function AllowUnlimited({
  onAllow,
  onClose,
}: {
  onAllow: () => void;
  onClose: () => void;
}): ReactElement {
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancel.current?.focus();
  }, []);
  return (
    <Modal
      label="Let members' agents run without limits?"
      className="members-confirm"
      onClose={onClose}
    >
      <div className="modal-head">
        <h2 className="modal-title">
          Let members&apos; agents run without limits?
        </h2>
      </div>
      <p className="members-confirm-text">
        Members&apos; agents will run as you on this computer. They can read any
        file you can, run commands, and use your agent sign-ins. Only turn this
        on for people you trust with this computer.
      </p>
      <div className="members-confirm-actions">
        <button ref={cancel} type="button" className="button" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="button danger" onClick={onAllow}>
          Allow
        </button>
      </div>
    </Modal>
  );
}

export function SharingSwitches({
  runtime,
}: {
  runtime: RuntimeSummary;
}): ReactElement {
  const { agents } = useWorkspace();
  const [asking, setAsking] = useState(false);
  const unlimited = runtime.membersUnlimited;
  const setUnlimited = (on: boolean): void => {
    agents.configure(runtime.id, { kind: "members", unlimited: on });
  };
  return (
    <>
      <label className="runtime-share">
        <span>
          <span className="permission-label">Share with this workspace</span>
          <span className="permission-detail">
            {unlimited
              ? "Members can run agents and jobs here. Their agents run without limits: they can read any file you can and run commands. Settings and sign-in stay yours."
              : "Members can run agents and jobs here. Their agents can read and change only what they can open in this workspace, and can't run commands on this computer. Settings and sign-in stay yours."}
          </span>
        </span>
        <span className="switch">
          <input
            type="checkbox"
            role="switch"
            checked={runtime.shared}
            aria-label={`Share ${runtime.name}`}
            onChange={(event) => {
              agents.share(runtime.id, event.target.checked);
            }}
          />
          <span aria-hidden="true" />
        </span>
      </label>
      <label className="runtime-share runtime-unlimited">
        <span>
          <span className="permission-label">
            Let members&apos; agents run without limits
          </span>
          <span className="permission-detail">
            Their agents use your permission setting and ask the member who
            started them.
          </span>
        </span>
        <span className="switch">
          <input
            type="checkbox"
            role="switch"
            checked={unlimited}
            disabled={!runtime.online}
            aria-label={`Let members' agents run without limits on ${runtime.name}`}
            onChange={(event) => {
              if (event.target.checked) setAsking(true);
              else setUnlimited(false);
            }}
          />
          <span aria-hidden="true" />
        </span>
      </label>
      {asking && (
        <AllowUnlimited
          onAllow={() => {
            setAsking(false);
            setUnlimited(true);
          }}
          onClose={() => {
            setAsking(false);
          }}
        />
      )}
    </>
  );
}
