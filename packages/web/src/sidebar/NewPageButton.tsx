import type { ReactElement, ReactNode } from "react";
import type { TreeEntry } from "@conotes/protocol";
import { MenuButton } from "../menus/MenuButton";
import type { MenuItem } from "../menus/Menu";
import { createPage } from "../workspace/actions";
import { templatesOf } from "../workspace/pageTree";
import { useWorkspace, useWorkspaceState } from "../workspace/WorkspaceContext";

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
  const create = (template: TreeEntry | null): void => {
    createPage(workspace, null, template);
    onCreate?.();
  };
  const label = "New page";
  if (templates.length === 0) {
    return (
      <button
        type="button"
        className={className}
        aria-label={showLabel ? undefined : label}
        title={showLabel ? undefined : label}
        onClick={() => {
          create(null);
        }}
      >
        {children}
      </button>
    );
  }
  const items: MenuItem[] = [
    {
      id: "blank",
      label: "Blank page",
      icon: "page",
      onSelect: () => {
        create(null);
      },
    },
    ...templates.map((template) => ({
      id: template.path,
      label: template.title,
      section: "Templates",
      ...(template.icon === undefined
        ? { icon: "page" as const }
        : { emoji: template.icon }),
      onSelect: () => {
        create(template);
      },
    })),
  ];
  return (
    <MenuButton
      label={label}
      className={className}
      items={items}
      showLabel={showLabel}
    >
      {children}
    </MenuButton>
  );
}
