import type { ReactElement } from "react";
import { sessionSchema } from "@conotes/protocol";
import type { Session } from "@conotes/protocol";
import { askServer } from "./accountApi";
import { AccountCard, Field, FormError, textOf } from "./AccountCard";
import { NewAccountFields, newAccountOf } from "./SignInForm";
import { useFormSubmit } from "./useFormSubmit";

export function SetupScreen({
  code,
  onDone,
}: {
  code: string;
  onDone: (session: Session) => void;
}): ReactElement {
  const { busy, error, onSubmit } = useFormSubmit(async (form) => {
    const answer = await askServer(
      "/api/setup",
      { code: textOf(form, "code"), ...newAccountOf(form) },
      sessionSchema,
    );
    if (!answer.ok) return answer.error.message;
    onDone(answer.value);
    return null;
  });
  return (
    <AccountCard
      title="Set up CoNotes"
      lead="Create the owner account for this server. Then invite your team and share pages."
    >
      <form className="account-form" onSubmit={onSubmit}>
        <Field
          label="Setup code"
          name="code"
          autoComplete="off"
          defaultValue={code}
          hint="Printed by the server when it started, or set by your host"
        />
        <NewAccountFields />
        <FormError message={error} />
        <button type="submit" className="button primary" disabled={busy}>
          {busy ? "Creating…" : "Create owner account"}
        </button>
      </form>
    </AccountCard>
  );
}
