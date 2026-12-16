import { useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";
import type { TreeEntry } from "@conotes/protocol";
import { renamePage } from "../workspace/actions";
import { useUi, useWorkspace } from "../workspace/WorkspaceContext";

export function PageTitle({
  pageId,
  entry,
  onDone,
}: {
  pageId: string;
  entry: TreeEntry | undefined;
  onDone: () => void;
}): ReactElement {
  const workspace = useWorkspace();
  const field = useRef<HTMLTextAreaElement>(null);
  const saved = entry?.title ?? "Untitled";
  const [draft, setDraft] = useState<string | null>(null);
  const shouldFocus = useUi((ui) => ui.focusTitle === pageId);

  useEffect(() => {
    if (!shouldFocus || field.current === null) return;
    field.current.focus();
    field.current.select();
    workspace.ui.update((ui) => ({ ...ui, focusTitle: null }));
  }, [shouldFocus, workspace]);

  const commit = (): void => {
    if (draft !== null && entry !== undefined)
      renamePage(workspace, entry, draft);
    setDraft(null);
  };

  return (
    <textarea
      ref={field}
      className="page-title"
      aria-label="Page title"
      rows={1}
      spellCheck={false}
      value={draft ?? saved}
      onChange={(event) => {
        setDraft(event.target.value.replace(/\n/g, ""));
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
          onDone();
        } else if (event.key === "Escape") {
          setDraft(null);
          event.currentTarget.blur();
        }
      }}
    />
  );
}
