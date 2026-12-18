import type { IncomingMessage } from "node:http";
import {
  pairingApproveRequestSchema,
  pairingCodeRequestSchema,
  pairingStartRequestSchema,
  tokenRequestSchema,
} from "@conotes/protocol";
import type { PairingApproved, PairingPreview } from "@conotes/protocol";
import { ApiRefusal, readJson } from "../http/apiMessages";
import { addressOf, limited, signedInUser } from "./accountRoutes";
import { refuseKnownWorkspace } from "./moves";
import type { Pending } from "./pairings";
import { computerHashOf } from "./runtimeSockets";
import type { Team } from "./team";

const stillWaiting =
  "This code was used or has expired. Run conotes connect again";

function waitingFor(team: Team, code: string): Promise<Pending> {
  const pending = team.pairings.waiting(code);
  if (pending === null) throw new ApiRefusal("expired", stillWaiting);
  return Promise.resolve(pending);
}

export async function answerPairing(
  team: Team,
  request: IncomingMessage,
  route: string,
): Promise<object | null> {
  const { store, pairings } = team;
  switch (route) {
    case "POST /api/pairing": {
      if (!team.limits.pairing.allow(`start ${addressOf(team, request)}`)) {
        throw new ApiRefusal("rate-limited", "Too many tries. Wait a minute");
      }
      const body = await readJson(request, pairingStartRequestSchema);
      const started = pairings.start({
        ...body,
        computerHash: computerHashOf(request),
      });
      if (started === null) {
        throw new ApiRefusal(
          "rate-limited",
          "Too many computers are waiting to pair. Try again in a few minutes",
        );
      }
      return started;
    }
    case "POST /api/pairing/state": {
      const body = await readJson(request, tokenRequestSchema);
      return pairings.state(body.token);
    }
    case "POST /api/pairing/preview": {
      const userId = signedInUser(team, request);
      const body = await readJson(request, pairingCodeRequestSchema);
      const pending = await limited(team, "pairing", userId, () =>
        waitingFor(team, body.code),
      );
      const { name: computer, computerHash, moving, joining } = pending.asked;
      const preview: PairingPreview = {
        name: computer,
        expiresAt: new Date(pending.expiresAt).toISOString(),
        moving: moving?.name ?? null,
        several: joining !== undefined,
        workspaces: store.workspaces
          .of(userId)
          .filter(({ id }) => joining?.has.includes(id) !== true)
          .map(({ id, name, private: own }) => ({
            id,
            name,
            private: own,
            reconnects:
              store.runtimes.sameComputer({
                workspaceId: id,
                ownerId: userId,
                computerHash,
              })?.name ?? null,
          })),
      };
      return preview;
    }
    case "POST /api/pairing/approve": {
      const userId = signedInUser(team, request);
      const body = await readJson(request, pairingApproveRequestSchema);
      const pending = await limited(team, "pairing", userId, () =>
        waitingFor(team, body.code),
      );
      if (pending.approved !== null) {
        throw new ApiRefusal("expired", stillWaiting);
      }
      const { moving, joining, ...computer } = pending.asked;
      if (moving !== undefined) {
        refuseKnownWorkspace(store, moving.id);
        const token = team.moves.start({ userId, workspace: moving, computer });
        pairings.approve(pending, { state: "moving", token });
        return { workspaceIds: [moving.id] } satisfies PairingApproved;
      }
      const workspaceIds = [...new Set(body.workspaceIds)].filter(
        (id) => joining?.has.includes(id) !== true,
      );
      const [only, ...others] = workspaceIds;
      if (only === undefined || (joining === undefined && others.length > 0)) {
        throw new ApiRefusal("bad-request", "Choose a workspace");
      }
      const owner = store.accounts.user(userId);
      const paired = store.runtimes.pairAll(workspaceIds, {
        ownerId: userId,
        ...computer,
      });
      if (paired === "not-member" || owner === null) {
        throw new ApiRefusal(
          "forbidden",
          "Pair computers with your own workspaces",
        );
      }
      const computers = paired.map(({ runtime, token }) => ({
        runtimeId: runtime.id,
        token,
        workspaceId: runtime.workspaceId,
        workspaceName: store.workspaces.get(runtime.workspaceId)?.name ?? "",
        owner: owner.name,
      }));
      for (const { runtime } of paired) team.runtimeLinks.drop(runtime.id);
      const [first] = computers;
      if (joining !== undefined) {
        pairings.approve(pending, { state: "joined", computers });
      } else if (first !== undefined) {
        pairings.approve(pending, { state: "approved", ...first });
      }
      for (const { runtime } of paired) {
        const host = await team.open(runtime.workspaceId);
        host.computers.paired(runtime, { userId, name: owner.name });
      }
      return { workspaceIds } satisfies PairingApproved;
    }
    default:
      return null;
  }
}
