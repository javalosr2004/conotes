import type { IncomingMessage } from "node:http";
import {
  pairingApproveRequestSchema,
  pairingCodeRequestSchema,
  pairingStartRequestSchema,
  tokenRequestSchema,
} from "@conotes/protocol";
import type { PairingPreview, WorkspaceRef } from "@conotes/protocol";
import { ApiRefusal, readJson } from "../http/apiMessages";
import { addressOf, limited, signedInUser } from "./accountRoutes";
import { refuseKnownWorkspace } from "./moves";
import type { Pending } from "./pairings";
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
      const started = pairings.start(
        body.name,
        body.publicKey,
        body.moving ?? null,
      );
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
      const preview: PairingPreview = {
        name: pending.name,
        expiresAt: new Date(pending.expiresAt).toISOString(),
        moving: pending.moving?.name ?? null,
        workspaces: store.workspaces
          .of(userId)
          .map(({ id, name, private: own }) => ({ id, name, private: own })),
      };
      return preview;
    }
    case "POST /api/pairing/approve": {
      const userId = signedInUser(team, request);
      const body = await readJson(request, pairingApproveRequestSchema);
      const pending = await limited(team, "pairing", userId, () =>
        waitingFor(team, body.code),
      );
      if (pending.moving !== null) {
        refuseKnownWorkspace(store, pending.moving.id);
        if (pending.approved !== null) {
          throw new ApiRefusal("expired", stillWaiting);
        }
        const token = team.moves.start({
          userId,
          workspace: pending.moving,
          computer: { name: pending.name, publicKey: pending.publicKey },
        });
        pairings.approve(pending, { state: "moving", token });
        const moving: WorkspaceRef = { workspaceId: pending.moving.id };
        return moving;
      }
      if (body.workspaceId === null) {
        throw new ApiRefusal("bad-request", "Choose a workspace");
      }
      const workspace = store.workspaces.get(body.workspaceId);
      const paired = store.runtimes.pair({
        ownerId: userId,
        workspaceId: body.workspaceId,
        name: pending.name,
        publicKey: pending.publicKey,
      });
      if (paired === "not-member" || workspace === null) {
        throw new ApiRefusal(
          "forbidden",
          "Pair computers with your own workspaces",
        );
      }
      const owner = store.accounts.user(userId);
      pairings.approve(pending, {
        state: "approved",
        runtimeId: paired.runtime.id,
        token: paired.token,
        workspaceId: workspace.id,
        workspaceName: workspace.name,
        owner: owner?.name ?? "You",
      });
      const host = await team.open(workspace.id);
      host.computers.paired(paired.runtime, {
        userId,
        name: owner?.name ?? "You",
      });
      const answer: WorkspaceRef = { workspaceId: workspace.id };
      return answer;
    }
    default:
      return null;
  }
}
