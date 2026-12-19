import type { TreeEntry } from "@conotes/protocol";
import type { MenuItem } from "../menus/Menu";
import { createPage } from "../workspace/actions";
import { templateGroup } from "../workspace/pageTree";
import type { Workspace } from "../workspace/workspace";

export function newPageItems(
  workspace: Workspace,
  templates: readonly TreeEntry[],
  parent: TreeEntry | null,
  onCreate?: () => void,
): MenuItem[] {
  const create = (template: TreeEntry | null): void => {
    createPage(workspace, parent, template);
    onCreate?.();
  };
  return [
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
      section: templateGroup(template),
      ...(template.icon === undefined
        ? { icon: "template" as const }
        : { emoji: template.icon }),
      onSelect: () => {
        create(template);
      },
    })),
  ];
}
