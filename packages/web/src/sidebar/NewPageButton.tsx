import type { ReactElement, ReactNode } from "react";
import { MenuButton } from "../menus/MenuButton";
import { createPage } from "../workspace/actions";
import { templatesOf } from "../workspace/pageTree";
import { useWorkspace, useWorkspaceState } from "../workspace/WorkspaceContext";
import { newPageItems } from "./newPageItems";

export function NewPageButton({
  className,
  showLabel,
  onCreate,
  children,
}: {
  className: string;
  showLabel: boolean;
  onCreate?: () => void;
  children: ReactNode;
}): ReactElement {
  const workspace = useWorkspace();
  const tree = useWorkspaceState((state) => state);
  const templates = templatesOf(tree);
  const label = "New page";
  if (templates.length === 0) {
    return (
      <button
        type="button"
        className={className}
        aria-label={showLabel ? undefined : label}
        title={showLabel ? undefined : label}
        onClick={() => {
          createPage(workspace, null);
          onCreate?.();
        }}
      >
        {children}
      </button>
    );
  }
  return (
    <MenuButton
      label={label}
      className={className}
      items={newPageItems(workspace, templates, null, onCreate)}
      showLabel={showLabel}
    >
      {children}
    </MenuButton>
  );
}
