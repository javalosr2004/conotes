import type { ReactElement } from "react";
import { Icon } from "../ui/icons";
import { useUi, useWorkspace } from "../workspace/WorkspaceContext";
import { withoutNotice } from "../workspace/workspaceUi";

export function Notices(): ReactElement {
  const workspace = useWorkspace();
  const notices = useUi((ui) => ui.notices);
  return (
    <section className="notices" aria-label="Notices">
      <div role="status" aria-live="polite">
        {notices.map((notice) => (
          <div key={notice.id} className="notice">
            <div className="notice-text">
              <p className="notice-title">{notice.title}</p>
              <p className="notice-detail">{notice.detail}</p>
              {notice.action !== undefined && (
                <button
                  type="button"
                  className="button outlined notice-action"
                  onClick={() => {
                    notice.action?.run();
                    workspace.ui.update((ui) => withoutNotice(ui, notice.id));
                  }}
                >
                  {notice.action.label}
                </button>
              )}
            </div>
            <button
              type="button"
              className="button icon"
              aria-label={`Dismiss: ${notice.title}`}
              title="Dismiss"
              onClick={() => {
                workspace.ui.update((ui) => withoutNotice(ui, notice.id));
              }}
            >
              <Icon name="close" />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
