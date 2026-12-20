import { useState } from "react";
import type { ReactElement } from "react";
import type { PluginPart } from "@conotes/core";
import { proposedFilesSchema } from "@conotes/protocol";
import type { Manifest, ProposedFiles } from "@conotes/protocol";
import { askServer } from "../accounts/accountApi";
import { useStore } from "../state/store";
import { Icon } from "../ui/icons";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { PluginDetails, PluginTrust } from "./PluginDetails";

function sourceOf(data: string): string {
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return `Not text (${String(bytes.length)} bytes).`;
  }
}

function Files({ proposalId }: { proposalId: string }): ReactElement {
  const [files, setFiles] = useState<ProposedFiles["files"] | null>(null);
  const [error, setError] = useState("");
  const load = async (): Promise<void> => {
    const answer = await askServer(
      "/api/plugins",
      { action: "review", proposal: proposalId },
      proposedFilesSchema,
    );
    if (answer.ok) setFiles(answer.value.files);
    else setError(answer.error.message);
  };
  return (
    <details
      className="plugin-files"
      onToggle={(event) => {
        if (event.currentTarget.open && files === null) void load();
      }}
    >
      <summary>Look at the files</summary>
      {error !== "" && (
        <p className="plugins-error" role="alert">
          {error}
        </p>
      )}
      {files?.map((file) => (
        <details
          key={file.path}
          onToggle={(event) => {
            event.stopPropagation();
          }}
        >
          <summary>
            {file.path}{" "}
            <span className="plugins-meta">
              {file.change === "same" ? "unchanged" : file.change}
            </span>
          </summary>
          <pre tabIndex={0}>{sourceOf(file.data)}</pre>
        </details>
      ))}
    </details>
  );
}

function Adds({ manifest }: { manifest: Manifest }): ReactElement | null {
  const { blocks = [], inline = [] } = manifest;
  if (blocks.length + inline.length === 0) return null;
  return (
    <ul className="plugin-adds" aria-label="Adds">
      {blocks.map((use) => (
        <li key={`block ${use.language}`}>
          Block <code>{use.language}</code>: {use.description}
        </li>
      ))}
      {inline.map((use) => (
        <li key={`inline ${use.name}`}>
          In text, {use.name}: {use.description}
        </li>
      ))}
    </ul>
  );
}

function Outcome({ part }: { part: PluginPart }): ReactElement {
  const rows = useStore(useWorkspace().runtime.plugins.rows, (state) => state);
  const row = rows.find(
    ({ manifest }) =>
      manifest.id === part.manifest.id &&
      manifest.version === part.manifest.version,
  );
  switch (part.status) {
    case "installed":
      if (row?.enabled === false) {
        return (
          <p className="prompt-answer">
            {part.replaces === null ? "Installed" : "Updated"}. The plugin is
            turned off in Plugins, so it is not running.
          </p>
        );
      }
      return row?.error === undefined ? (
        <p className="prompt-answer">Installed.</p>
      ) : (
        <p className="plugins-error" role="alert">
          Installed, with a problem: {row.error}
        </p>
      );
    case "dismissed":
      return <p className="prompt-answer">Dismissed. Nothing was installed.</p>;
    case "failed":
      return <p className="plugins-error">Not installed: {part.error}</p>;
    case "waiting":
    case "expired":
      return <p className="prompt-answer">The turn ended before an answer.</p>;
  }
}

export function PluginProposal({
  part,
  agent,
}: {
  part: PluginPart;
  agent: string;
}): ReactElement {
  const { plugins } = useWorkspace().runtime;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { manifest, proposalId, replaces, status } = part;
  const isUpdate = replaces !== null;
  const answer = (send: () => Promise<unknown>): void => {
    setBusy(true);
    setError("");
    send().catch((reason: unknown) => {
      setBusy(false);
      setError(reason instanceof Error ? reason.message : String(reason));
    });
  };
  return (
    <section
      className="prompt-card"
      data-status={
        status === "waiting" || status === "expired" ? status : "answered"
      }
      aria-label={`${agent} made ${isUpdate ? "an update for the" : "the"} plugin ${manifest.name}`}
    >
      <p className="prompt-title">
        <Icon name="artifact" />
        <span>
          {agent} made {isUpdate ? "an update for your plugin" : "a new plugin"}
        </span>
      </p>
      <PluginDetails manifest={manifest} />
      {isUpdate && (
        <p className="plugins-meta">
          {replaces} → {manifest.version}
        </p>
      )}
      <Adds manifest={manifest} />
      {status === "waiting" ? (
        <>
          <Files proposalId={proposalId} />
          <PluginTrust />
          {error !== "" && (
            <p className="plugins-error" role="alert">
              {error}
            </p>
          )}
          <div className="prompt-options">
            <button
              type="button"
              className="button answer is-primary"
              disabled={busy}
              onClick={() => {
                answer(() => plugins.installProposed(proposalId, manifest.id));
              }}
            >
              {isUpdate ? "Update" : "Install"}
            </button>
            <button
              type="button"
              className="button answer"
              disabled={busy}
              onClick={() => {
                answer(() =>
                  plugins.refresh({
                    action: "answer",
                    proposal: proposalId,
                    install: false,
                  }),
                );
              }}
            >
              Dismiss
            </button>
          </div>
        </>
      ) : (
        <Outcome part={part} />
      )}
    </section>
  );
}
