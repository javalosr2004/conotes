import type { ReactElement } from "react";
import { linkPreviewSchema, sessionSchema } from "@conotes/protocol";
import type { PageRole, Session } from "@conotes/protocol";
import { askServer } from "./accountApi";
import { AccountCard, Field, FormError, textOf } from "./AccountCard";
import { useFormSubmit } from "./useFormSubmit";
import { usePreview } from "./usePreview";

const roleWords: Record<PageRole, string> = {
  editor: "to edit",
  commenter: "to read and comment on",
  viewer: "to read",
};

export function ShareLinkScreen({
  linkId,
  token,
  session,
  onJoined,
}: {
  linkId: string;
  token: string;
  session: Session;
  onJoined: (session: Session) => void;
}): ReactElement {
  const preview = usePreview(
    () => askServer("/api/links/preview", { linkId, token }, linkPreviewSchema),
    `${linkId}#${token}`,
  );
  const { busy, error, onSubmit } = useFormSubmit(async (form) => {
    const answer = await askServer(
      "/api/links/join",
      { linkId, token, name: textOf(form, "name") },
      sessionSchema,
    );
    if (!answer.ok) return answer.error.message;
    onJoined(answer.value);
    return null;
  });
  if (preview === null) {
    return (
      <AccountCard title="Shared page" lead="Opening the page…">
        {null}
      </AccountCard>
    );
  }
  if (!preview.ok) {
    return (
      <AccountCard title="This link does not work" lead={preview.error.message}>
        <p className="account-foot">Ask whoever shared it for a new link.</p>
      </AccountCard>
    );
  }
  const { pageTitle, role } = preview.value;
  return (
    <AccountCard
      title={pageTitle || "Untitled"}
      lead={`Someone shared this page with you ${roleWords[role]}. Choose the name others will see.`}
    >
      <form className="account-form" onSubmit={onSubmit}>
        <Field label="Your name" name="name" autoComplete="name" autoFocus />
        <FormError message={error} />
        <button type="submit" className="button primary" disabled={busy}>
          {busy ? "Opening…" : "Open page"}
        </button>
      </form>
      {session.kind === "user" && (
        <p className="account-foot">
          You are signed in as {session.user.name}. Opening this link signs you
          out in this browser and opens the page as a guest.
        </p>
      )}
    </AccountCard>
  );
}
