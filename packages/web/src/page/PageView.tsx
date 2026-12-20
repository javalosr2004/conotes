import "./page.css";
import { useEffect, useState } from "react";
import { canCommentAs, canEditAs } from "@conotes/core";
import type { ReactElement } from "react";
import { CommentCard } from "../comments/CommentCard";
import { CommentCount, CommentMarkers } from "../comments/CommentMarkers";
import { OutlineRail } from "../outline/OutlineRail";
import { OutlineSelect } from "../outline/OutlineSelect";
import { useStore } from "../state/store";
import { BottomToolbar } from "../toolbar/BottomToolbar";
import { SelectionBubble } from "../toolbar/SelectionBubble";
import { WikiMenu } from "../toolbar/WikiMenu";
import { SlashMenu } from "../toolbar/SlashMenu";
import { MentionMenu } from "../mentions/MentionMenu";
import {
  useEntryById,
  useUi,
  useWorkspace,
  useWorkspaceState,
} from "../workspace/WorkspaceContext";
import { roleOn } from "../workspace/workspaceState";
import { BlockBox } from "./BlockBox";
import { PageEditorContext } from "./PageEditorContext";
import { PageFiles } from "./PageFiles";
import { InstructionsNote } from "./InstructionsNote";
import { PageHead } from "./PageHead";
import { TemplateNote } from "./TemplateNote";
import type { PageSession } from "./pageSession";

export function PageView({
  session,
  active,
}: {
  session: PageSession;
  active: boolean;
}): ReactElement {
  const workspace = useWorkspace();
  const entry = useEntryById(session.pageId);
  const editor = useStore(session.state, (state) => state.editor);
  const role = useWorkspaceState((state) => roleOn(state, session.pageId));
  const conflicts = useStore(session.state, (state) => state.conflicts);
  const focusTitle = useUi((ui) => ui.focusTitle === session.pageId);
  const [pane, setPane] = useState<HTMLElement | null>(null);
  const [dock, setDock] = useState<HTMLElement | null>(null);
  const [page, setPage] = useState<HTMLElement | null>(null);
  const card = useStore(session.state, (state) => state.comments.card);
  const linkedFrom = useStore(session.state, (state) => state.linkedFrom);

  useEffect(() => {
    if (!focusTitle || !active || editor === null) return;
    editor.focusTitle();
    workspace.ui.update((ui) => ({ ...ui, focusTitle: null }));
  }, [focusTitle, active, editor, workspace]);

  const jump = useUi((ui) => ui.jump);
  useEffect(() => {
    if (!active || editor === null || jump?.pageId !== session.pageId) return;
    const heading = session.state
      .get()
      .snapshot?.headings.find(
        (item) => item.text.trim().toLowerCase() === jump.heading.toLowerCase(),
      );
    if (heading) editor.scrollToBlock(heading.id);
    workspace.ui.update((ui) => ({ ...ui, jump: null }));
  }, [active, editor, jump, session, workspace]);

  const context = editor === null ? null : { session, editor, pane, dock };

  return (
    <PageEditorContext value={context}>
      <div className="page-view" hidden={!active}>
        {context !== null && <OutlineSelect />}
        {context !== null && <OutlineRail />}
        <div ref={setPane} className="page-pane">
          <article
            ref={setPage}
            className="page"
            aria-label={entry?.title ?? "Untitled"}
          >
            {entry && <PageHead entry={entry} editable={canEditAs(role)} />}
            {entry && <InstructionsNote entry={entry} />}
            {entry && <TemplateNote entry={entry} />}
            {context !== null && <CommentCount />}
            {context !== null && <CommentMarkers page={page} />}
            {conflicts > 0 && (
              <p className="page-conflicts" role="status">
                A change made outside CoNotes overlapped with an edit here. Both
                versions are kept on the page.
              </p>
            )}
            <div
              className="page-editor-host"
              ref={(host) => {
                if (host !== null && session.place.parentElement !== host) {
                  host.append(session.place);
                }
              }}
            />
            {entry && <PageFiles entry={entry} linkedFrom={linkedFrom} />}
          </article>
        </div>
        {active && context !== null && (
          <>
            {canEditAs(role) && (
              <>
                {pane !== null && (
                  <BlockBox pane={pane} editor={context.editor} />
                )}
                <div ref={setDock} className="toolbar-dock">
                  <BottomToolbar />
                </div>
                <SlashMenu />
                <WikiMenu />
                <MentionMenu />
              </>
            )}
            {canCommentAs(role) && (
              <SelectionBubble commentOnly={!canEditAs(role)} />
            )}
            {card !== null && (
              <CommentCard card={card} canComment={canCommentAs(role)} />
            )}
          </>
        )}
      </div>
    </PageEditorContext>
  );
}
