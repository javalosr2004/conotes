import { useState } from "react";
import type { ReactElement } from "react";
import type { PageRole } from "@conotes/protocol";
import { shareUrl } from "../accounts/routes";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { CopyField } from "../ui/CopyField";
import { pageRoles, roleLabels } from "./roleWords";
import type { AccessList } from "./useAccessList";

const linkWords: Record<PageRole, string> = {
  editor: "Anyone with this link can edit",
  commenter: "Anyone with this link can comment",
  viewer: "Anyone with this link can view",
};

export function ShareLinks({
  pageId,
  list,
}: {
  pageId: string;
  list: AccessList;
}): ReactElement {
  const workspace = useWorkspace();
  const [role, setRole] = useState<PageRole>("viewer");
  const links = list.links.filter((link) => link.pageId === pageId);
  const origin = window.location.origin;
  return (
    <section className="share-section" aria-labelledby="share-links">
      <h3 id="share-links" className="share-heading">
        Links
      </h3>
      <p className="share-note">
        Guests see this page and the pages inside it, nothing else.
      </p>
      {links.map((link) => (
        <div key={link.id} className="share-link">
          <div className="share-link-head">
            <span>{linkWords[link.role]}</span>
            <button
              type="button"
              className="button share-revoke"
              onClick={() => {
                workspace.client.send({ type: "link.revoke", linkId: link.id });
              }}
            >
              Turn off
            </button>
          </div>
          <CopyField
            label={`Share link. ${linkWords[link.role]}`}
            value={shareUrl(origin, link.id, link.token)}
          />
        </div>
      ))}
      <div className="share-create">
        <select
          className="select"
          aria-label="Role for a new link"
          value={role}
          onChange={(event) => {
            const chosen = pageRoles.find(
              (item) => item === event.target.value,
            );
            if (chosen !== undefined) setRole(chosen);
          }}
        >
          {pageRoles.map((item) => (
            <option key={item} value={item}>
              {roleLabels[item]}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="button outlined"
          onClick={() => {
            workspace.client.send({ type: "link.create", pageId, role });
          }}
        >
          Create link
        </button>
      </div>
    </section>
  );
}
