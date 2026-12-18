import { useStore } from "../state/store";
import { useState } from "react";
import type { ReactElement } from "react";
import { Modal } from "../ui/Modal";
import { openDialog } from "../workspace/actions";
import { useWorkspace } from "../workspace/WorkspaceContext";
import {
  chooseTheme,
  selectedTheme,
  themeSchema,
  colorTokens,
  fontTokens,
} from "./theme";
import type { Preference } from "./theme";

export function ThemeDialog(): ReactElement {
  const workspace = useWorkspace();
  const close = (): void => {
    openDialog(workspace, null);
  };
  const selected = useStore(selectedTheme, (state) => state);
  const [error, setError] = useState("");
  const { choice, custom } = selected;
  function choose(next: Preference): void {
    setError(chooseTheme(next) ? "" : "This browser couldn’t save your theme.");
  }
  async function load(file: File): Promise<void> {
    try {
      const parsed = themeSchema.safeParse(JSON.parse(await file.text()));
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        setError(
          issue
            ? [issue.path.join("."), issue.message].filter(Boolean).join(": ")
            : "Invalid theme.",
        );
        return;
      }
      choose({ choice: "custom", custom: parsed.data });
    } catch {
      setError("Choose a valid JSON file.");
    }
  }
  return (
    <Modal label="Theme" className="is-small" onClose={close}>
      <div className="modal-head">
        <h2 className="modal-title">Theme</h2>
        <button type="button" className="button" onClick={close}>
          Done
        </button>
      </div>
      <div
        className="modal-body modal-form"
        style={{ overflowWrap: "anywhere" }}
      >
        <div
          role="radiogroup"
          aria-label="Theme for this browser"
          className="field"
        >
          {(["dark", "light", "system", "custom"] as const).map((value) =>
            value === "custom" && !custom ? null : (
              <label key={value} style={{ paddingBlock: 6, cursor: "pointer" }}>
                <input
                  type="radio"
                  name="theme"
                  checked={choice === value}
                  onChange={() => {
                    choose({ choice: value, custom });
                  }}
                />{" "}
                {
                  {
                    dark: "Dark",
                    light: "Light",
                    system: "Match system",
                    custom: custom?.name,
                  }[value]
                }
              </label>
            ),
          )}
        </div>
        {custom && (
          <button
            type="button"
            className="button"
            onClick={() => {
              choose({
                choice: choice === "custom" ? custom.base : choice,
                custom: null,
              });
            }}
          >
            Remove custom theme
          </button>
        )}
        <label className="field">
          <span className="field-label">Import a custom theme (.json)</span>
          <input
            type="file"
            accept=".json,application/json"
            style={{ maxWidth: "100%" }}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void load(file);
            }}
          />
        </label>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <details className="field-hint">
          <summary>Theme file format</summary>
          <p>
            <code>
              {'{"name":"Paper","base":"light","tokens":{"--paper":"#fbfaf7"}}'}
            </code>
          </p>
          <p>
            Use light or dark as the base. Omitted values come from that theme.
          </p>
          <p>Colors — {colorTokens.join(", ")}</p>
          <p>Font families — {fontTokens.join(", ")}</p>
        </details>
      </div>
    </Modal>
  );
}
