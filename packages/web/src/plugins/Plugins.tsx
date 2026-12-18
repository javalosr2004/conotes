import "./plugins.css";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactElement } from "react";
import { pluginFilesSchema, pluginLimit } from "@conotes/protocol";
import type { Manifest } from "@conotes/protocol";
import type { Panel } from "../app/api";
import { MountedPanel } from "../side/SidePanel";
import { useStore } from "../state/store";
import { Modal } from "../ui/Modal";
import { openDialog } from "../workspace/actions";
import { useUi, useWorkspace } from "../workspace/WorkspaceContext";
import { createPluginManager, lastStartUnfinished } from "./manager";
import type { PluginRow } from "./manager";

const pausedMessage = lastStartUnfinished
  ? "Plugins are off because CoNotes did not finish starting last time."
  : "Plugins are off.";

type ParsedBundle = ReturnType<typeof pluginFilesSchema.parse>;

function pathIn(file: File): string {
  return file.webkitRelativePath.split("/").slice(1).join("/");
}

async function readPluginFolder(chosen: File[]): Promise<ParsedBundle> {
  const files = chosen.filter(
    (file) =>
      !pathIn(file)
        .split("/")
        .some((part) => part.startsWith(".")),
  );
  if (
    files.length > 200 ||
    files.reduce((sum, file) => sum + file.size, 0) > pluginLimit
  ) {
    throw new Error("Choose up to 200 files totaling at most 5 MB.");
  }
  const encoded = await Promise.all(
    files.map(async (file) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let text = "";
      for (let index = 0; index < bytes.length; index += 8192) {
        text += String.fromCharCode(...bytes.subarray(index, index + 8192));
      }
      return { path: pathIn(file), data: btoa(text) };
    }),
  );
  const result = pluginFilesSchema.safeParse(encoded);
  if (!result.success) throw new Error(result.error.issues[0]?.message);
  return result.data;
}

function PluginDetails({ manifest }: { manifest: Manifest }): ReactElement {
  return (
    <div>
      <div>
        <strong>{manifest.name}</strong>{" "}
        <span className="plugins-meta">
          {manifest.version}
          {manifest.author !== undefined && manifest.author !== ""
            ? ` · ${manifest.author}`
            : ""}
        </span>
      </div>
      {manifest.description !== undefined && manifest.description !== "" && (
        <div className="plugins-description">{manifest.description}</div>
      )}
    </div>
  );
}

function PluginSettings({ panel }: { panel: Panel }): ReactElement {
  const [opened, setOpened] = useState(false);
  return (
    <details
      className="plugins-settings"
      onToggle={() => {
        setOpened(true);
      }}
    >
      <summary>Settings</summary>
      {opened && <MountedPanel panel={panel} />}
    </details>
  );
}

function PluginItem({
  row,
  confirmingRemove,
  eraseData,
  onToggle,
  onStartRemove,
  onEraseChange,
  onConfirmRemove,
  onCancelRemove,
}: {
  row: PluginRow;
  confirmingRemove: boolean;
  eraseData: boolean;
  onToggle: () => void;
  onStartRemove: () => void;
  onEraseChange: (checked: boolean) => void;
  onConfirmRemove: () => void;
  onCancelRemove: () => void;
}): ReactElement {
  const { manifest, enabled, error, settings } = row;
  return (
    <section className="plugins-item">
      <div className="plugins-head">
        <PluginDetails manifest={manifest} />
        <label className="plugins-switch">
          <input
            type="checkbox"
            role="switch"
            aria-label={manifest.name}
            checked={enabled}
            onChange={onToggle}
          />
          {enabled ? "On" : "Off"}
        </label>
      </div>
      {error !== undefined && error !== "" && (
        <p className="plugins-error" role="alert">
          {error}
        </p>
      )}
      {settings !== undefined && (
        <PluginSettings key={row.root} panel={settings} />
      )}
      {confirmingRemove ? (
        <div className="plugins-actions">
          <label className="plugins-switch">
            <input
              type="checkbox"
              checked={eraseData}
              onChange={(event) => {
                onEraseChange(event.target.checked);
              }}
            />
            Also delete my data
          </label>
          <button
            type="button"
            className="button danger"
            onClick={onConfirmRemove}
          >
            Confirm removal
          </button>
          <button type="button" className="button" onClick={onCancelRemove}>
            Cancel
          </button>
        </div>
      ) : (
        <div className="plugins-actions">
          <button
            type="button"
            className="button outlined"
            onClick={onStartRemove}
          >
            Remove
          </button>
        </div>
      )}
    </section>
  );
}

export function Plugins(): ReactElement | null {
  const workspace = useWorkspace();
  const show = useUi((ui) => ui.dialog?.kind === "plugins");
  const service = useMemo(() => createPluginManager(workspace), [workspace]);
  const rows = useStore(service.rows, (state) => state);
  const paused = useStore(service.paused, (state) => state);
  const input = useRef<HTMLInputElement | null>(null);
  const [candidate, setCandidate] = useState<ParsedBundle | null>(null);
  const [error, setError] = useState("");
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [eraseId, setEraseId] = useState<string | null>(null);

  useEffect(() => service.listen(), [service]);

  function close(): void {
    setCandidate(null);
    setError("");
    setRemoveId(null);
    setEraseId(null);
    openDialog(workspace, null);
  }

  function submit(body: unknown): void {
    setError("");
    void service.refresh(body).then(
      () => {
        setCandidate(null);
        setRemoveId(null);
        setEraseId(null);
      },
      (reason: unknown) => {
        setError(String(reason));
      },
    );
  }

  const existing = rows.find(
    (row) => row.manifest.id === candidate?.manifest.id,
  );

  if (!show) {
    return paused ? (
      <div className="plugins-banner" role="status">
        <span>{pausedMessage}</span>
        <button
          type="button"
          className="button"
          onClick={() => {
            openDialog(workspace, { kind: "plugins" });
          }}
        >
          Manage plugins
        </button>
        <button
          type="button"
          className="button primary"
          onClick={() => {
            service.resume();
          }}
        >
          Turn back on
        </button>
      </div>
    ) : null;
  }

  return (
    <Modal label="Plugins" className="is-small" onClose={close}>
      <div className="modal-head">
        <h2 className="modal-title">Plugins</h2>
        <button className="button" type="button" onClick={close}>
          Done
        </button>
      </div>
      <div className="modal-body modal-form plugins-body">
        {paused && (
          <div className="plugins-notice" role="status">
            <span>{pausedMessage}</span>
            <button
              type="button"
              className="button primary"
              onClick={() => {
                service.resume();
              }}
            >
              Turn plugins back on
            </button>
          </div>
        )}
        {error !== "" && (
          <p className="plugins-error" role="alert">
            {error}
          </p>
        )}
        {candidate !== null ? (
          <>
            <PluginDetails manifest={candidate.manifest} />
            <p className="plugins-meta">
              {candidate.manifest.id}
              {existing !== undefined
                ? ` · ${existing.manifest.version} → ${candidate.manifest.version}`
                : ""}
            </p>
            <p>
              A plugin can read and change everything you can in CoNotes.
              Install only plugins you trust.
            </p>
            <div className="plugins-actions">
              <button
                className="button primary"
                type="button"
                onClick={() => {
                  submit({ action: "install", bundle: candidate.files });
                }}
              >
                {existing !== undefined ? "Update" : "Install"}
              </button>
              <button
                className="button"
                type="button"
                onClick={() => {
                  setCandidate(null);
                }}
              >
                Cancel
              </button>
            </div>
          </>
        ) : (
          <>
            <input
              hidden
              multiple
              type="file"
              aria-label="Plugin folder"
              ref={(element) => {
                element?.setAttribute("webkitdirectory", "");
                input.current = element;
              }}
              onChange={(event) => {
                const files = Array.from(event.currentTarget.files ?? []);
                event.currentTarget.value = "";
                setError("");
                if (files.length > 0) {
                  void readPluginFolder(files).then(
                    setCandidate,
                    (reason: unknown) => {
                      setError(String(reason));
                    },
                  );
                }
              }}
            />
            <div className="plugins-actions">
              <button
                className="button outlined"
                type="button"
                onClick={() => {
                  input.current?.click();
                }}
              >
                Add plugin…
              </button>
            </div>
            {rows.length === 0 && (
              <p className="plugins-empty">No plugins installed.</p>
            )}
            {rows.map((row) => (
              <PluginItem
                key={row.manifest.id}
                row={row}
                confirmingRemove={removeId === row.manifest.id}
                eraseData={eraseId === row.manifest.id}
                onToggle={() => {
                  submit({
                    action: "toggle",
                    id: row.manifest.id,
                    enabled: !row.enabled,
                  });
                }}
                onStartRemove={() => {
                  setRemoveId(row.manifest.id);
                  setEraseId(null);
                }}
                onEraseChange={(checked) => {
                  setEraseId(checked ? row.manifest.id : null);
                }}
                onConfirmRemove={() => {
                  submit({
                    action: "remove",
                    id: row.manifest.id,
                    erase: eraseId === row.manifest.id,
                  });
                }}
                onCancelRemove={() => {
                  setRemoveId(null);
                  setEraseId(null);
                }}
              />
            ))}
          </>
        )}
      </div>
    </Modal>
  );
}
