import "./plugins.css";
import type { ReactElement } from "react";
import type { Manifest } from "@conotes/protocol";

export function PluginDetails({
  manifest,
}: {
  manifest: Manifest;
}): ReactElement {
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

export function PluginTrust(): ReactElement {
  return (
    <p>
      A plugin can read and change everything you can in CoNotes. Install only
      plugins you trust.
    </p>
  );
}
