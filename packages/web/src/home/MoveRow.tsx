import type { ReactElement } from "react";
import type { WorkspaceMove } from "@conotes/protocol";
import { workspaceRoot } from "../accounts/routes";
import { Icon } from "../ui/icons";
import { askHome } from "./homeApi";
import { shortPath } from "./homePaths";

function progressOf(
  move: Extract<WorkspaceMove, { state: "copying" }>,
): string {
  return move.files === 0
    ? "Getting the files ready…"
    : `Copied ${String(move.copied)} of ${String(move.files)} files`;
}

export function MoveRow({
  move,
  homeFolder,
  onChanged,
}: {
  move: WorkspaceMove;
  homeFolder: string;
  onChanged: () => Promise<void>;
}): ReactElement {
  const host = new URL(move.server).host;
  const clear = (): void => {
    void askHome("/api/home/moves/clear", {
      workspaceId: move.workspaceId,
    }).then(onChanged);
  };
  const button = (label: string): ReactElement => (
    <button type="button" className="button" onClick={clear}>
      {label}
    </button>
  );
  switch (move.state) {
    case "starting":
    case "copying":
    case "finishing":
      return (
        <li className="home-row approving">
          <div className="home-row-main">
            <span className="home-row-name">
              Moving {move.name} to {host}
            </span>
            <span className="home-row-detail" role="status">
              {move.state === "copying"
                ? progressOf(move)
                : move.state === "finishing"
                  ? "Almost done…"
                  : `Asking ${host}…`}
            </span>
          </div>
          {move.state !== "finishing" && button("Cancel")}
        </li>
      );
    case "approving":
      return (
        <li className="home-row approving">
          <div className="home-row-main">
            <span className="home-row-name">
              Waiting for approval to move {move.name} to {host}
            </span>
            <span className="home-row-detail">
              Approve it on the page that opened. It shows this code:
            </span>
            <span className="home-code">{move.code}</span>
          </div>
          <div className="home-row-buttons">
            <a
              className="button"
              href={move.link}
              target="_blank"
              rel="noreferrer"
            >
              Approve
              <Icon name="external" />
            </a>
            {button("Cancel")}
          </div>
        </li>
      );
    case "moved":
      return (
        <li className="home-row approving">
          <div className="home-row-main">
            <span className="home-row-name">
              {move.name} moved to {host}
            </span>
            <span className="home-row-detail">
              {move.synced
                ? "Your agents work there from this computer. Changes in "
                : "This computer could not connect to it, so your agents do not work there yet. "}
              <bdi>{shortPath(move.folder, homeFolder)}</bdi>
              {move.synced
                ? " and on the server stay in sync."
                : " is now a separate copy, without its chats and jobs."}
            </span>
          </div>
          <div className="home-row-buttons">
            <a
              className="button"
              href={`${move.server}${workspaceRoot(move.workspaceId)}`}
              target="_blank"
              rel="noreferrer"
            >
              Open
              <Icon name="external" />
            </a>
            {button("Done")}
          </div>
        </li>
      );
    case "failed":
      return (
        <li className="home-row missing">
          <div className="home-row-main">
            <span className="home-row-name">
              {move.name} did not move to {host}
            </span>
            <span className="home-row-detail">
              {move.message}. It is still here, as it was.
            </span>
          </div>
          {button("Dismiss")}
        </li>
      );
  }
}
