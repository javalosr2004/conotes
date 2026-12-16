import { createContext, useContext } from "react";
import type { Store } from "../state/store";
import type { EditorInstance } from "./editorBoundary";
import type { EditorView } from "./editorView";

export interface PageEditorContextValue {
  editor: EditorInstance | null;
  view: Store<EditorView>;
  pane: HTMLElement | null;
}

export const PageEditorContext = createContext<PageEditorContextValue | null>(
  null,
);

export function usePageEditor(): PageEditorContextValue {
  const value = useContext(PageEditorContext);
  if (value === null) throw new Error("No page is open");
  return value;
}
