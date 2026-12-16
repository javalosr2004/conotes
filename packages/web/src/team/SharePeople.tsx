import type { ReactElement } from "react";
import { roleOnPage } from "@conotes/core";
import type { PageRole } from "@conotes/protocol";
import { MenuButton } from "../menus/MenuButton";
import type { MenuItem } from "../menus/Menu";
import { Icon } from "../ui/icons";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { pageRoles, roleLabels, workspaceRoles } from "./roleWords";
import type { AccessList } from "./useAccessList";

type Member = AccessList["members"][number];

function memberMenu(
  member: Member,
  send: ReturnType<typeof useWorkspace>["client"]["send"],
): MenuItem[] {
  return [
    ...workspaceRoles.map((role): MenuItem => ({
      id: role,
      label: roleLabels[role],
      section: "In the whole workspace",
      checked: member.role === role,
      onSelect: () => {
        send({ type: "member.setRole", userId: member.userId, role });
      },
    })),
    {
      id: "remove",
      label: "Remove from workspace",
      icon: "trash",
      section: "In the whole workspace",
      danger: true,
      onSelect: () => {
        send({ type: "member.remove", userId: member.userId });
      },
    },
  ];
}

export function SharePeople({
  pageId,
  ancestors,
  list,
}: {
  pageId: string;
  ancestors: readonly (string | null)[];
  list: AccessList;
}): ReactElement {
  const workspace = useWorkspace();
  const send = workspace.client.send;
  return (
    <section className="share-section" aria-labelledby="share-people">
      <h3 id="share-people" className="share-heading">
        People
      </h3>
      <ul className="share-people">
        {list.members.map((member) => {
          const pages = list.grants.filter(
            (grant) => grant.userId === member.userId,
          );
          const access = { role: member.role, pages };
          const own = pages.find((grant) => grant.pageId === pageId);
          const inherited = roleOnPage(access, ancestors) ?? member.role;
          return (
            <li key={member.userId} className="share-person">
              <span className="share-avatar" aria-hidden="true">
                {member.name.slice(0, 1).toUpperCase()}
              </span>
              <span className="share-who">
                <span className="share-name">{member.name}</span>
                <span className="share-email">{member.email}</span>
              </span>
              {member.role === "owner" ? (
                <span className="share-fixed">Owner</span>
              ) : (
                <select
                  className="select"
                  aria-label={`${member.name} on this page`}
                  value={own?.role ?? ""}
                  onChange={(event) => {
                    const role =
                      pageRoles.find((item) => item === event.target.value) ??
                      null;
                    send({
                      type: "grant.set",
                      pageId,
                      userId: member.userId,
                      role,
                    });
                  }}
                >
                  <option value="">{roleLabels[inherited]} · inherited</option>
                  {pageRoles.map((role: PageRole) => (
                    <option key={role} value={role}>
                      {roleLabels[role]}
                    </option>
                  ))}
                </select>
              )}
              <MenuButton
                label={`${member.name}: workspace role ${roleLabels[member.role]}`}
                menuLabel={`${member.name} in this workspace`}
                className="button icon"
                items={memberMenu(member, send)}
                placement="bottom-end"
              >
                <Icon name="more" />
              </MenuButton>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
