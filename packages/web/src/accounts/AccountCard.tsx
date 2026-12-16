import "./accounts.css";
import "../ui/button.css";
import "../ui/field.css";
import type { ReactElement, ReactNode } from "react";
import { Logo } from "../brand/Logo";

export function AccountCard({
  title,
  lead,
  children,
}: {
  title: string;
  lead: ReactNode;
  children: ReactNode;
}): ReactElement {
  return (
    <main className="account">
      <section className="account-card" aria-labelledby="account-title">
        <header className="account-head">
          <Logo size={36} />
          <h1 id="account-title" className="account-title">
            {title}
          </h1>
          <p className="account-lead">{lead}</p>
        </header>
        {children}
      </section>
    </main>
  );
}

export function Field({
  label,
  hint,
  ...input
}: {
  label: string;
  hint?: string;
  name: string;
  type?: string;
  autoComplete?: string;
  defaultValue?: string;
  minLength?: number;
  required?: boolean;
  autoFocus?: boolean;
}): ReactElement {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <input className="field-input" required {...input} />
      {hint !== undefined && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function FormError({
  message,
}: {
  message: string | null;
}): ReactElement {
  return (
    <p className="form-error" role="alert">
      {message}
    </p>
  );
}

export function textOf(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}
