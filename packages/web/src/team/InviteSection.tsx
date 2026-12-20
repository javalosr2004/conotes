import { useState } from "react";
import type { ReactElement } from "react";
import type { Role } from "@conotes/protocol";
import { inviteUrl } from "../accounts/routes";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { CopyField } from "../ui/CopyField";
import { roleLabels, workspaceRoles } from "./roleWords";
import type { AccessList, CreatedSecret } from "./useAccessList";

export function InviteSection({
  workspaceName,
  list,
  created,
}: {
  workspaceName: string;
  list: AccessList;
  created: CreatedSecret | null;
}): ReactElement {
  const workspace = useWorkspace();
  const [role, setRole] = useState<Role>("editor");
  const [email, setEmail] = useState("");
  const fresh = created?.kind === "invitation" ? created : null;
  return (
    <section className="share-section" aria-labelledby="share-invite">
      <h3 id="share-invite" className="share-heading">
        Invite to {workspaceName}
      </h3>
      <form
        className="share-create"
        onSubmit={(event) => {
          event.preventDefault();
          const trimmed = email.trim();
          workspace.client.send({
            type: "invitation.create",
            role,
            email: trimmed === "" ? null : trimmed,
          });
          setEmail("");
        }}
      >
        <input
          className="field-input is-small share-email-input"
          type="email"
          aria-label="Only for this email (optional)"
          placeholder="Only for this email (optional)"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
          }}
        />
        <select
          className="select"
          aria-label="Role for the invitation"
          value={role}
          onChange={(event) => {
            const chosen = workspaceRoles.find(
              (item) => item === event.target.value,
            );
            if (chosen !== undefined) setRole(chosen);
          }}
        >
          {workspaceRoles.map((item) => (
            <option key={item} value={item}>
              {roleLabels[item]}
            </option>
          ))}
        </select>
        <button type="submit" className="button outlined">
          Create invitation
        </button>
      </form>
      {fresh !== null &&
        list.invitations.some((item) => item.id === fresh.id) && (
          <div className="share-fresh">
            <p className="share-note">
              Send this link yourself. It works once, within seven days, and is
              not shown again.
            </p>
            <CopyField
              label="Invitation link"
              value={inviteUrl(window.location.origin, fresh.token)}
            />
          </div>
        )}
      {list.invitations.length > 0 && (
        <ul className="share-invitations" aria-label="Open invitations">
          {list.invitations.map((item) => (
            <li key={item.id} className="share-invitation">
              <span className="share-who">
                <span className="share-name">
                  {item.email ?? "Anyone with the link"}
                </span>
                <span className="share-email">
                  {roleLabels[item.role]} · waiting until{" "}
                  {new Date(item.expiresAt).toLocaleDateString()}
                </span>
              </span>
              <button
                type="button"
                className="button share-revoke"
                onClick={() => {
                  workspace.client.send({
                    type: "invitation.revoke",
                    invitationId: item.id,
                  });
                }}
              >
                Revoke
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
