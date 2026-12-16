import "./page.css";
import "./prose.css";
import { useState } from "react";
import type { ReactElement } from "react";
import { OutlineRail } from "../outline/OutlineRail";
import { OutlineSelect } from "../outline/OutlineSelect";
import { createStore, useStore } from "../state/store";
import type { Store } from "../state/store";
import { BottomToolbar } from "../toolbar/BottomToolbar";
import { SelectionBubble } from "../toolbar/SelectionBubble";
import { SlashMenu } from "../toolbar/SlashMenu";
import { useEntryById } from "../workspace/WorkspaceContext";
import { Breadcrumbs } from "./Breadcrumbs";
import type { EditorInstance } from "./editorBoundary";
import { emptyEditorView } from "./editorView";
import { PageEditor } from "./PageEditor";
import { PageEditorContext } from "./PageEditorContext";
import { PageFiles } from "./PageFiles";
import type { PageState } from "./pageState";
import { PageTitle } from "./PageTitle";

export function PageView({
  pageId,
  store,
  active,
}: {
  pageId: string;
  store: Store<PageState>;
  active: boolean;
}): ReactElement {
  const page = useStore(store, (state) => state);
  const entry = useEntryById(pageId);
  const [editor, setEditor] = useState<EditorInstance | null>(null);
  const [view] = useState(() => createStore(emptyEditorView));
  const [pane, setPane] = useState<HTMLElement | null>(null);

  return (
    <PageEditorContext value={{ editor, view, pane }}>
      <div className="page-view" hidden={!active}>
        <OutlineSelect />
        <OutlineRail />
        <div ref={setPane} className="page-pane">
          <article className="page" aria-label={entry?.title ?? "Untitled"}>
            {entry && <Breadcrumbs entry={entry} />}
            <PageTitle
              pageId={pageId}
              entry={entry}
              onDone={() => {
                editor?.focus();
              }}
            />
            {page.doc !== null && (
              <PageEditor
                key={page.snapshotCount}
                pageId={pageId}
                doc={page.doc}
                view={view}
                onEditor={setEditor}
              />
            )}
            {entry && <PageFiles entry={entry} />}
          </article>
        </div>
        {active && editor !== null && (
          <>
            <BottomToolbar pageId={pageId} />
            <SelectionBubble />
            <SlashMenu />
          </>
        )}
      </div>
    </PageEditorContext>
  );
}
