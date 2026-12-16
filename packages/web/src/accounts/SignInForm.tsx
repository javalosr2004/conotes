import type { ReactElement } from "react";
import { sessionSchema } from "@conotes/protocol";
import type { Session } from "@conotes/protocol";
import { askServer } from "./accountApi";
import { Field, FormError, textOf } from "./AccountCard";
import { useFormSubmit } from "./useFormSubmit";

export function SignInForm({
  onSignedIn,
}: {
  onSignedIn: (session: Session) => void;
}): ReactElement {
  const { busy, error, onSubmit } = useFormSubmit(async (form) => {
    const answer = await askServer(
      "/api/sign-in",
      { email: textOf(form, "email"), password: textOf(form, "password") },
      sessionSchema,
    );
    if (!answer.ok) return answer.error.message;
    onSignedIn(answer.value);
    return null;
  });
  return (
    <form className="account-form" onSubmit={onSubmit}>
      <Field
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        autoFocus
      />
      <Field
        label="Password"
        name="password"
        type="password"
        autoComplete="current-password"
      />
      <FormError message={error} />
      <button type="submit" className="button primary" disabled={busy}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}

export function NewAccountFields(): ReactElement {
  return (
    <>
      <Field label="Your name" name="name" autoComplete="name" autoFocus />
      <Field label="Email" name="email" type="email" autoComplete="email" />
      <Field
        label="Password"
        name="password"
        type="password"
        autoComplete="new-password"
        minLength={8}
        hint="At least 8 characters"
      />
    </>
  );
}

export function newAccountOf(form: FormData): {
  name: string;
  email: string;
  password: string;
} {
  return {
    name: textOf(form, "name"),
    email: textOf(form, "email"),
    password: textOf(form, "password"),
  };
}
