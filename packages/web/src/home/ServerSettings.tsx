import "../settings/computers.css";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactElement } from "react";
import type { JoinedServer, JoinedServerSettings } from "@conotes/protocol";
import { FormError } from "../accounts/AccountCard";
import { AgentHandoffs } from "../settings/AgentHandoffs";
import {
  limitedDetail,
  permissionChoices,
  unlimitedDetail,
} from "../settings/permissionChoices";
import { Icon } from "../ui/icons";
import { Modal } from "../ui/Modal";
import { AgentPlace } from "./AgentPlace";
import { askHome } from "./homeApi";

type Joined = Extract<JoinedServer, { state: "joined" }>;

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
      className="is-small"
      onClose={onClose}
    >
      <div className="modal-head">
        <h2 className="modal-title">
          Let members&apos; agents run without limits?
        </h2>
      </div>
      <p className="modal-text">
        Members&apos; agents will run as you on this computer. They can read any
        file you can, run commands, and use your agent sign-ins. Only turn this
        on for people you trust with this computer.
      </p>
      <div className="modal-actions">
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

export function ServerSettings({
  server,
  onChanged,
  onClose,
}: {
  server: Joined;
  onChanged: () => Promise<void>;
  onClose: () => void;
}): ReactElement {
  const [saving, setSaving] = useState<Partial<JoinedServerSettings>[]>([]);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const groupId = useId();
  const host = new URL(server.server).host;
  const settings = saving.reduce<JoinedServerSettings>(
    (shown, change) => ({ ...shown, ...change }),
    server.settings,
  );
  const save = (change: Partial<JoinedServerSettings>): void => {
    setSaving((all) => [...all, change]);
    void askHome("/api/home/servers/settings", {
      server: server.address,
      settings: change,
    }).then(async (answer) => {
      setError(answer.ok ? null : answer.error.message);
      await onChanged();
      setSaving((all) => all.filter((item) => item !== change));
    });
  };
  return (
    <Modal
      label={`This computer on ${host}`}
      className="computers server-settings"
      onClose={onClose}
    >
      <div className="modal-head">
        <h2 className="modal-title">This computer on {host}</h2>
        <button
          type="button"
          className="button icon"
          aria-label="Close"
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="modal-body computers-body">
        <p className="computers-intro">
          You decide here what {server.workspaceName} may do on this computer.
          The server only shows these settings; it cannot change them.
        </p>
        <AgentPlace server={server} onChanged={onChanged} />
        {!server.local && (
          <>
            <label className="runtime-share">
              <span>
                <span className="permission-label">
                  Share with {server.workspaceName}
                </span>
                <span className="permission-detail">
                  {settings.membersUnlimited ? unlimitedDetail : limitedDetail}
                </span>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={settings.shared}
                aria-label={`Share this computer with ${server.workspaceName}`}
                onChange={(event) => {
                  save({ shared: event.target.checked });
                }}
              />
            </label>
            <label className="runtime-share runtime-unlimited">
              <span>
                <span className="permission-label">
                  Let members&apos; agents run without limits
                </span>
                <span className="permission-detail">
                  Their agents use your permission setting and ask the member
                  who started them.
                </span>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={settings.membersUnlimited}
                aria-label="Let members' agents run without limits"
                onChange={(event) => {
                  if (event.target.checked) setAsking(true);
                  else save({ membersUnlimited: false });
                }}
              />
            </label>
          </>
        )}
        <fieldset className="permission-default">
          <legend className="runtime-label">Permissions</legend>
          {permissionChoices.map((choice) => (
            <label key={choice.value} className="permission-choice">
              <input
                type="radio"
                name={groupId}
                value={choice.value}
                checked={settings.permissionDefault === choice.value}
                onChange={() => {
                  save({ permissionDefault: choice.value });
                }}
              />
              <span>
                <span className="permission-label">{choice.label}</span>
                <span className="permission-detail">{choice.detail}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <AgentHandoffs
          value={settings.agentHandoffs}
          onSave={(agentHandoffs) => {
            save({ agentHandoffs });
          }}
        />
        <FormError message={error} />
      </div>
      {asking && (
        <AllowUnlimited
          onAllow={() => {
            setAsking(false);
            save({ membersUnlimited: true });
          }}
          onClose={() => {
            setAsking(false);
          }}
        />
      )}
    </Modal>
  );
}
