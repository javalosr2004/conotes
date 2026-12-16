import { useState } from "react";
import type { ReactElement } from "react";
import { invitationPreviewSchema, workspaceRefSchema } from "@conotes/protocol";
import type { Role, Session } from "@conotes/protocol";
import { askServer } from "./accountApi";
import { AccountCard, FormError } from "./AccountCard";
import { NewAccountFields, SignInForm, newAccountOf } from "./SignInForm";
import { useFormSubmit } from "./useFormSubmit";
import { usePreview } from "./usePreview";

const roleWords: Record<Role, string> = {
  owner: "an owner",
  editor: "an editor",
  commenter: "a commenter",
  viewer: "a viewer",
};

export function InviteScreen({
  token,
  session,
  onSession,
  onJoined,
}: {
  token: string;
  session: Session;
  onSession: (session: Session) => void;
  onJoined: (workspaceId: string) => void;
}): ReactElement {
  const [signingIn, setSigningIn] = useState(false);
  const preview = usePreview(
    () =>
      askServer("/api/invitations/preview", { token }, invitationPreviewSchema),
    token,
  );
  const signedIn = session.kind === "user";
  const { busy, error, onSubmit } = useFormSubmit(async (form) => {
    const answer = await askServer(
      "/api/invitations/accept",
      { token, account: signedIn ? null : newAccountOf(form) },
      workspaceRefSchema,
    );
    if (!answer.ok) return answer.error.message;
    onJoined(answer.value.workspaceId);
    return null;
  });
  if (preview === null) {
    return (
      <AccountCard title="Invitation" lead="Opening your invitation…">
        {null}
      </AccountCard>
    );
  }
  if (!preview.ok) {
    return (
      <AccountCard
        title="This invitation does not work"
        lead={preview.error.message}
      >
        <p className="account-foot">Ask whoever invited you for a new link.</p>
      </AccountCard>
    );
  }
  const { workspaceName, role, invitedBy } = preview.value;
  return (
    <AccountCard
      title={`Join ${workspaceName}`}
      lead={`${invitedBy} invited you as ${roleWords[role]}.`}
    >
      {signingIn && !signedIn ? (
        <SignInForm onSignedIn={onSession} />
      ) : (
        <form className="account-form" onSubmit={onSubmit}>
          {!signedIn && <NewAccountFields />}
          <FormError message={error} />
          <button type="submit" className="button primary" disabled={busy}>
            {signedIn
              ? `Join as ${session.user.name}`
              : busy
                ? "Joining…"
                : "Create account and join"}
          </button>
        </form>
      )}
      {!signedIn && (
        <p className="account-foot">
          {signingIn ? "New to this server? " : "Already have an account? "}
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setSigningIn(!signingIn);
            }}
          >
            {signingIn ? "Create one" : "Sign in"}
          </button>
        </p>
      )}
    </AccountCard>
  );
}
