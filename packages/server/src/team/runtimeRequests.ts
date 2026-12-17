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

export async function answerRuntimeRequest(
  team: Team,
  workspaceId: string,
  listener: Listener,
  message: RuntimeRequest,
): Promise<void> {
  const paired = team.store.runtimes.get(message.runtimeId);
  if (paired?.workspaceId !== workspaceId) {
    throw new RequestError("not-found", "No such computer");
  }
  if (paired.ownerId !== listener.userId) {
    throw new RequestError(
      "forbidden",
      message.type === "runtime.share"
        ? "Only the computer's owner can share it"
        : "Only the computer's owner can remove it",
    );
  }
  if (message.type === "runtime.forget") {
    await forgetRuntimes(team, workspaceId, [paired.id]);
    return;
  }
  team.store.runtimes.setShared(paired.id, message.shared);
  const host = await team.open(workspaceId);
  await host.computers.share(listener.userId, paired.id, message.shared);
}
