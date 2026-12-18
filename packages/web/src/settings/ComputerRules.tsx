import type { RuntimeSummary } from "@conotes/protocol";
import type { ReactElement } from "react";
import { Icon } from "../ui/icons";
import { useWorkspace } from "../workspace/WorkspaceContext";
import {
  limitedDetail,
  permissionLabel,
  unlimitedDetail,
} from "./permissionChoices";

function settingsLink(
  runtime: RuntimeSummary,
  workspaceId: string,
): string | null {
  if (runtime.localApp === undefined) return null;
  const link = new URL(runtime.localApp);
  link.searchParams.set("server", window.location.origin);
  link.searchParams.set("workspace", workspaceId);
  return link.href;
}

export function ComputerRules({
  runtime,
}: {
  runtime: RuntimeSummary;
}): ReactElement {
  const workspace = useWorkspace();
  const link = settingsLink(runtime, workspace.id);
  return (
    <div className="computer-rules">
      <h4 className="runtime-label">Set on {runtime.name}</h4>
      <dl className="computer-rules-list">
        <div>
          <dt>Sharing</dt>
          <dd>
            {runtime.shared
              ? runtime.membersUnlimited
                ? unlimitedDetail
                : limitedDetail
              : "Only you can use this computer's agents."}
          </dd>
        </div>
        <div>
          <dt>Permissions</dt>
          <dd>{permissionLabel(runtime.permissionDefault)}</dd>
        </div>
        <div>
          <dt>Agent handoffs</dt>
          <dd>
            {runtime.agentHandoffs === 0
              ? "Only people start agents."
              : `Up to ${String(runtime.agentHandoffs)} agent turns from one thing you did.`}
          </dd>
        </div>
      </dl>
      {link === null ? (
        <p className="permission-detail">
          Only {runtime.name} can change these. Run <code>npx conotes</code>{" "}
          there.
        </p>
      ) : (
        <>
          <a
            className="button computer-rules-change"
            href={link}
            target="_blank"
            rel="noreferrer"
          >
            Change on this computer
            <Icon name="external" />
          </a>
          <p className="permission-detail">
            Only {runtime.name} can change these, so open this there.
          </p>
        </>
      )}
    </div>
  );
}
