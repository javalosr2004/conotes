import type { Workspace } from "./workspace";
import { withNotice } from "./workspaceUi";

const patienceMs = 1000;

export function leaveOnceSaved(
  workspace: Pick<Workspace, "pages" | "ui">,
): (go: () => void) => void {
  let patience: ReturnType<typeof setTimeout> | undefined;
  return (go) => {
    clearTimeout(patience);
    const cancel = workspace.pages.whenSaved(() => {
      clearTimeout(patience);
      go();
    });
    if (!workspace.pages.hasUnsaved()) return;
    patience = setTimeout(() => {
      cancel();
      workspace.ui.update((ui) =>
        withNotice(ui, {
          title: "Your last typing is not saved yet",
          detail: "Leaving now loses it.",
          action: { label: "Leave anyway", run: go },
        }),
      );
    }, patienceMs);
  };
}
