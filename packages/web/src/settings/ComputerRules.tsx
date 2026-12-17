import type { RuntimeSummary } from "@conotes/protocol";
import type { ReactElement } from "react";
import { Icon } from "../ui/icons";
import {
  limitedDetail,
  permissionLabel,
  unlimitedDetail,
} from "./permissionChoices";

function settingsLink(runtime: RuntimeSummary): string | null {
  if (runtime.localApp === undefined) return null;
  const link = new URL(runtime.localApp);
  link.searchParams.set("server", window.location.origin);
  return link.href;
}

export function ComputerRules({
  runtime,
}: {
  runtime: RuntimeSummary;
}): ReactElement {
  const link = settingsLink(runtime);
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
      <p className="permission-detail">
        Sharing, limits, permissions and your own agents are set in CoNotes on{" "}
        {runtime.name} itself, so no server can change what runs there.
      </p>
      {link === null ? (
        <p className="permission-detail">
          To change them, run <code>npx conotes</code> on {runtime.name}.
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
            Opens CoNotes on {runtime.name}. From another device, change them on{" "}
            {runtime.name} itself.
          </p>
        </>
      )}
    </div>
  );
}
