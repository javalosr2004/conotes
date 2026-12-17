import type { ReactElement } from "react";
import type { LaunchCommand } from "@conotes/protocol";
import { AccountCard } from "./AccountCard";

export function LocalLocked({
  lead,
  command,
}: {
  lead: string;
  command: LaunchCommand;
}): ReactElement {
  return (
    <AccountCard title="Open CoNotes from its link" lead={lead}>
      <p className="account-foot">
        For a new link, run <code>{command} open</code> in a terminal on this
        computer. Each link works once, so this computer&apos;s notes stay
        yours.
      </p>
    </AccountCard>
  );
}
