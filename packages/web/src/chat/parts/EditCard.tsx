import { instructionsTitle, isInstructionsPath } from "@conotes/core";
import type { EditPart } from "@conotes/core";
import type { ReactElement } from "react";
import { useNarrowScreen } from "../../shell/useNarrowScreen";
import { Icon } from "../../ui/icons";
import { openWorkspacePath } from "../../workspace/actions";
import {
  useEntryById,
  useTabs,
  useWorkspace,
} from "../../workspace/WorkspaceContext";
import { Reply } from "../Reply";
import { ArtifactView, LiveSvg, WritingTail } from "./Artifacts";

export function fileTitle(path: string): string {
  if (isInstructionsPath(path)) return instructionsTitle;
  return path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");
}

function headline(part: EditPart, name: string): string {
  switch (part.status) {
    case "open":
      return part.via === "stream" ? `Writing ${name}` : `Editing ${name}`;
    case "applied":
      return part.artifact ? `Updated ${name}` : `Edited ${name}`;
    case "empty":
      return `Nothing written to ${name}`;
    case "rejected":
      return `Could not change ${name}`;
    case "moved":
      return `Moved out of ${name}`;
    case "undone":
      return `Undid edit to ${name}`;
  }
}

function Writing({ part }: { part: EditPart }): ReactElement | null {
  if (part.writing === "") return null;
  if (/\.svg$/i.test(part.path)) return <LiveSvg source={part.writing} />;
  if (part.artifact) return <WritingTail text={part.writing} />;
  return (
    <div className="edit-writing">
      <Reply text={part.writing} streaming />
    </div>
  );
}

const drawingFence = /^ {0,3}(?:`{3,}|~{3,})(?:svg|chart)\b/m;

function usePageInView(path: string): boolean {
  const narrow = useNarrowScreen();
  const active = useEntryById(useTabs((tabs) => tabs.active));
  return (
    !narrow &&
    active !== undefined &&
    (active.path === path || `${active.path}.md` === path)
  );
}

export function EditCard({
  part,
  turnEnded,
  ownUndo,
  onUndo,
  onMoveToChat,
}: {
  part: EditPart;
  turnEnded: boolean;
  ownUndo: boolean;
  onUndo: () => void;
  onMoveToChat: () => void;
}): ReactElement {
  const workspace = useWorkspace();
  const inView = usePageInView(part.path);
  const name = fileTitle(part.path);
  const applied = part.status === "applied";
  const moveable = part.via === "stream" && !part.artifact;
  return (
    <section
      className="edit-card"
      data-status={part.status}
      aria-label={headline(part, name)}
    >
      <header className="edit-head">
        <Icon name={part.artifact ? "artifact" : "edit"} />
        <span className="edit-title">{headline(part, name)}</span>
        {part.status === "open" && <span className="pulse" aria-hidden />}
        <button
          type="button"
          className="button edit-open"
          onClick={() => {
            openWorkspacePath(workspace, part.path);
          }}
        >
          Open
          <span className="visually-hidden"> {name}</span>
        </button>
      </header>
      {part.status === "open" &&
        (!inView || part.artifact || drawingFence.test(part.writing)) && (
          <Writing part={part} />
        )}
      {applied && part.artifact && (
        <ArtifactView path={part.path} version={part.editId} />
      )}
      {part.status === "rejected" && part.reason !== null && (
        <p className="edit-reason">{part.reason}</p>
      )}
      {part.status === "moved" && part.movedText !== null && (
        <Reply text={part.movedText} streaming={false} />
      )}
      {applied && turnEnded && (ownUndo || moveable) && (
        <div className="edit-actions">
          {ownUndo && (
            <button type="button" className="button" onClick={onUndo}>
              <Icon name="undo" />
              Undo
            </button>
          )}
          {moveable && (
            <button type="button" className="button" onClick={onMoveToChat}>
              <Icon name="chat" />
              Move to chat
            </button>
          )}
        </div>
      )}
    </section>
  );
}
