import { ThemeDialog } from "../theme/ThemeDialog";
import type { ReactElement } from "react";
import { FileViewer } from "../files/FileViewer";
import { QuickFind } from "../find/QuickFind";
import { ComputersDialog } from "../settings/ComputersDialog";
import { HistoryDialog } from "../history/HistoryDialog";
import { MoveDialog } from "../sidebar/MoveDialog";
import { TrashDialog } from "../sidebar/TrashDialog";
import { useStore } from "../state/store";
import { InviteDialog } from "../team/InviteDialog";
import { NewTeamspaceDialog } from "../team/NewTeamspaceDialog";
import { ServerRulesDialog } from "../team/ServerRulesDialog";
import { ServerUpdateDialog } from "../team/ServerUpdateDialog";
import { ShareDialog } from "../team/ShareDialog";
import { useUi, useWorkspace } from "../workspace/WorkspaceContext";

export function Dialogs(): ReactElement | null {
  const workspace = useWorkspace();
  const dialog = useUi((ui) => ui.dialog);
  const sessions = useStore(workspace.pages.sessions, (all) => all);
  if (dialog === null) return null;
  switch (dialog.kind) {
    case "plugins":
      return null;
    case "theme":
      return <ThemeDialog />;
    case "find":
      return <QuickFind />;
    case "history": {
      const session = sessions.get(dialog.pageId);
      return session === undefined ? null : <HistoryDialog session={session} />;
    }
    case "move":
      return <MoveDialog path={dialog.path} />;
    case "trash":
      return <TrashDialog />;
    case "file":
      return <FileViewer path={dialog.path} />;
    case "computers":
      return <ComputersDialog signIn={dialog.signIn ?? null} />;
    case "share":
      return <ShareDialog pageId={dialog.pageId} />;
    case "invite":
      return <InviteDialog />;
    case "newTeamspace":
      return <NewTeamspaceDialog />;
    case "serverRules":
      return <ServerRulesDialog rules={dialog.rules} />;
    case "serverUpdate":
      return <ServerUpdateDialog update={dialog.update} />;
  }
}
