import { useEffect, useRef } from "react";
import type { ReactElement } from "react";
import { linkedFileUrl } from "../files/fileUrl";
import type { Store } from "../state/store";
import { slashItems } from "../toolbar/commands";
import { entryById, folderOf } from "../workspace/pageTree";
import { useWorkspace } from "../workspace/WorkspaceContext";
import type { EditorInstance, SlashKey } from "./editorBoundary";
import {
  emptyEditorView,
  slashKeyOutcome,
  withSelection,
  withSlash,
} from "./editorView";
import type { EditorView } from "./editorView";
import type { DocJson } from "./pageState";
import { mountPlaceholderEditor } from "./placeholder/placeholderEditor";

function answerSlashKey(
  view: Store<EditorView>,
  editor: EditorInstance,
  key: SlashKey,
): boolean {
  const state = view.get();
  const items = slashItems(state.slash?.query ?? "");
  const outcome = slashKeyOutcome(state, key, items.length);
  switch (outcome.kind) {
    case "ignore":
      return false;
    case "close":
      view.update((current) => withSlash(current, null));
      return true;
    case "move":
      view.update(() => outcome.view);
      return true;
    case "choose": {
      const item = items[outcome.index];
      view.update((current) => withSlash(current, null));
      if (item !== undefined) editor.run(item.command, { replaceSlash: true });
      return true;
    }
  }
}

export function PageEditor({
  pageId,
  doc,
  view,
  onEditor,
}: {
  pageId: string;
  doc: DocJson;
  view: Store<EditorView>;
  onEditor: (editor: EditorInstance | null) => void;
}): ReactElement {
  const host = useRef<HTMLDivElement>(null);
  const workspace = useWorkspace();

  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    const fileUrl = (src: string): string => {
      const path = entryById(workspace.state.get(), pageId)?.path ?? "";
      return linkedFileUrl(folderOf(path), src);
    };
    const editor: EditorInstance = mountPlaceholderEditor(element, {
      doc,
      editable: true,
      label: "Page content",
      fileUrl,
      events: {
        outline: (outline) => {
          view.update((current) => ({ ...current, outline }));
        },
        selection: (selection) => {
          view.update((current) => withSelection(current, selection));
        },
        slash: (query) => {
          view.update((current) => withSlash(current, query));
        },
        slashKey: (key) => answerSlashKey(view, editor, key),
        steps: (steps) => {
          workspace.pages.sendSteps(pageId, steps);
        },
      },
    });
    onEditor(editor);
    return () => {
      editor.destroy();
      onEditor(null);
      view.update(() => emptyEditorView);
    };
  }, [doc, onEditor, pageId, view, workspace]);

  return <div ref={host} className="page-editor" />;
}
