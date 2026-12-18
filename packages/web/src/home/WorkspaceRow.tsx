import type { ReactElement } from "react";
import type { HomeWorkspace } from "@conotes/protocol";
import { MenuButton } from "../menus/MenuButton";
import { Icon } from "../ui/icons";
import { askHome } from "./homeApi";
import { shortPath } from "./homePaths";

export function WorkspaceRow({
  workspace,
  homeFolder,
  onOpen,
  onMove,
  onForgot,
}: {
  workspace: HomeWorkspace;
  homeFolder: string;
  onOpen: (workspaceId: string) => void;
  onMove: () => void;
  onForgot: () => Promise<void>;
}): ReactElement {
  const forget = (): void => {
    void askHome("/api/home/forget", { workspaceId: workspace.id }).then(
      onForgot,
    );
  };
  const where = shortPath(workspace.folder, homeFolder);
  if (workspace.missing) {
    return (
      <li className="home-row missing">
        <div className="home-row-main">
          <span className="home-row-name">{workspace.name}</span>
          <span className="home-row-detail">
            Missing: nothing is at <bdi>{where}</bdi> now
          </span>
        </div>
        <button
          type="button"
          className="button"
          aria-label={`Remove ${workspace.name} from this list`}
          onClick={forget}
        >
          Remove
        </button>
      </li>
    );
  }
  return (
    <li className="home-row">
      <button
        type="button"
        className="home-row-main home-row-open"
        onClick={() => {
          onOpen(workspace.id);
        }}
      >
        <span className="home-row-name">{workspace.name}</span>
        <bdi className="home-row-detail">{where}</bdi>
      </button>
      <MenuButton
        label={`More for ${workspace.name}`}
        menuLabel={workspace.name}
        className="button icon home-row-more"
        items={[
          {
            id: "move",
            label: "Move to a server…",
            icon: "server",
            onSelect: onMove,
          },
          {
            id: "forget",
            label: "Remove from this list",
            icon: "close",
            onSelect: forget,
          },
        ]}
      >
        <Icon name="more" />
      </MenuButton>
    </li>
  );
}
