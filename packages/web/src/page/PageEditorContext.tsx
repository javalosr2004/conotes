import { createContext, useContext } from "react";
import type { EditorHandle } from "@conotes/editor";
import { useStore } from "../state/store";
import type { PageSession } from "./pageSession";
import type { PageState } from "./pageState";

export interface PageEditorContextValue {
  session: PageSession;
  editor: EditorHandle;
  pane: HTMLElement | null;
  dock: HTMLElement | null;
}

export const PageEditorContext = createContext<PageEditorContextValue | null>(
  null,
);

export function usePageEditor(): PageEditorContextValue {
  const value = useContext(PageEditorContext);
  if (value === null) throw new Error("No page is open");
  return value;
}

export function usePageState<Selected>(
  select: (state: PageState) => Selected,
): Selected {
  return useStore(usePageEditor().session.state, select);
}
