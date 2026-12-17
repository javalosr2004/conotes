import type { Workspace } from "./workspace";

export function signedInUser(workspace: Workspace): string | null {
  const session = workspace.account?.session;
  return session?.kind === "user" ? session.user.id : null;
}
