import type { ReactElement } from "react";
import type { Session } from "@conotes/protocol";
import { AccountCard } from "./AccountCard";
import { SignInForm } from "./SignInForm";

export function SignInScreen({
  notice,
  onSignedIn,
}: {
  notice: string | null;
  onSignedIn: (session: Session) => void;
}): ReactElement {
  return (
    <AccountCard
      title="Sign in"
      lead={notice ?? "Welcome back. Your pages and agents are waiting."}
    >
      <SignInForm onSignedIn={onSignedIn} />
      <p className="account-foot">
        New here? Ask an owner of this server for an invitation link.
      </p>
    </AccountCard>
  );
}
