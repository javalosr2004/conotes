import type { ReactElement } from "react";
import { FileViewer } from "../files/FileViewer";
import { QuickFind } from "../find/QuickFind";
import { HistoryDialog } from "../history/HistoryDialog";
import { MoveDialog } from "../sidebar/MoveDialog";
import { TrashDialog } from "../sidebar/TrashDialog";
import { useStore } from "../state/store";
import { useUi, useWorkspace } from "../workspace/WorkspaceContext";

export function Dialogs(): ReactElement | null {
  const workspace = useWorkspace();
  const dialog = useUi((ui) => ui.dialog);
  const sessions = useStore(workspace.pages.sessions, (all) => all);
  if (dialog === null) return null;
  switch (dialog.kind) {
    case "find":
      return <QuickFind />;
    case "history": {
      const store = sessions.get(dialog.pageId);
      return store === undefined ? null : (
        <HistoryDialog pageId={dialog.pageId} store={store} />
      );
    }
    case "move":
      return <MoveDialog path={dialog.path} />;
    case "trash":
      return <TrashDialog />;
    case "file":
      return <FileViewer path={dialog.path} />;
  }
}
