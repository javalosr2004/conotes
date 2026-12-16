import { RequestError } from "../workspace/requestError";
import type { Listener, RuntimeRequest } from "../workspace/tabs";
import type { Team } from "./team";

export async function forgetRuntimes(
  team: Team,
  workspaceId: string,
  runtimeIds: readonly string[],
): Promise<void> {
  const host = await team.open(workspaceId);
  for (const runtimeId of runtimeIds) {
    team.store.runtimes.forget(runtimeId);
    team.runtimeLinks.drop(runtimeId);
    await host.computers.forget(runtimeId);
  }
}

export async function forgetRuntime(
  team: Team,
  workspaceId: string,
  listener: Listener,
  message: RuntimeRequest,
): Promise<void> {
  if (message.type === "runtime.share") {
    throw new RequestError("forbidden", "Sharing a computer comes later");
  }
  const paired = team.store.runtimes.get(message.runtimeId);
  if (paired?.workspaceId !== workspaceId) {
    throw new RequestError("not-found", "No such computer");
  }
  if (paired.ownerId !== listener.userId) {
    throw new RequestError(
      "forbidden",
      "Only the computer's owner can remove it",
    );
  }
  await forgetRuntimes(team, workspaceId, [paired.id]);
}
