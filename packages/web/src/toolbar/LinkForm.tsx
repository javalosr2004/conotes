import "../ui/field.css";
import { useState } from "react";
import type { ReactElement } from "react";
import { linkedPath } from "../files/fileUrl";
import { usePageEditor, usePageState } from "../page/PageEditorContext";
import { Icon } from "../ui/icons";
import { folderOf } from "../workspace/pageTree";
import { useEntryById, useTree } from "../workspace/WorkspaceContext";

const siteAddress = /^[\w-]+(?:\.[\w-]+)+(?:[:/?#]\S*)?$/;

export function LinkForm({ onDone }: { onDone: () => void }): ReactElement {
  const { session, editor } = usePageEditor();
  const current = usePageState((state) => state.snapshot?.link ?? null);
  const [address, setAddress] = useState(current ?? "");
  const tree = useTree();
  const page = useEntryById(session.pageId);

  const apply = (): void => {
    const href = address.trim();
    const local = linkedPath(folderOf(page?.path ?? ""), href);
    const site =
      siteAddress.test(href) && !(local !== null && tree.entries.has(local));
    editor.setLink(href === "" ? null : site ? `https://${href}` : href);
    onDone();
  };

  return (
    <form
      className="link-form"
      onSubmit={(event) => {
        event.preventDefault();
        apply();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onDone();
      }}
    >
      <input
        className="field-input"
        aria-label="Link address"
        placeholder="Paste a link"
        inputMode="url"
        autoCapitalize="off"
        autoComplete="off"
        spellCheck={false}
        autoFocus
        value={address}
        onChange={(event) => {
          setAddress(event.target.value);
        }}
      />
      <button
        type="submit"
        className="button icon tool-button"
        aria-label="Apply link"
        title="Apply link"
      >
        <Icon name="check" />
      </button>
      {current !== null && (
        <button
          type="button"
          className="button icon tool-button"
          aria-label="Remove link"
          title="Remove link"
          onClick={() => {
            editor.setLink(null);
            onDone();
          }}
        >
          <Icon name="trash" />
        </button>
      )}
    </form>
  );
}
