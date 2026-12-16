import type { IncomingMessage } from "node:http";
import {
  pairingApproveRequestSchema,
  pairingCodeRequestSchema,
  pairingStartRequestSchema,
  tokenRequestSchema,
} from "@conotes/protocol";
import type { PairingPreview, WorkspaceRef } from "@conotes/protocol";
import { ApiRefusal, readJson } from "../http/apiMessages";
import { limited, signedInUser } from "./accountRoutes";
import type { Team } from "./team";

const stillWaiting =
  "This code was used or has expired. Run conotes connect again";

export async function answerPairing(
  team: Team,
  request: IncomingMessage,
  route: string,
): Promise<object | null> {
  const { store, pairings } = team;
  switch (route) {
    case "POST /api/pairing": {
      limited(team, "pairing", request);
      const body = await readJson(request, pairingStartRequestSchema);
      return pairings.start(body.name, body.publicKey);
    }
    case "POST /api/pairing/state": {
      const body = await readJson(request, tokenRequestSchema);
      return pairings.state(body.token);
    }
    case "POST /api/pairing/preview": {
      const userId = signedInUser(team, request);
      limited(team, "pairing", request);
      const body = await readJson(request, pairingCodeRequestSchema);
      const pending = pairings.waiting(body.code);
      if (pending === null) throw new ApiRefusal("expired", stillWaiting);
      const preview: PairingPreview = {
        name: pending.name,
        expiresAt: new Date(pending.expiresAt).toISOString(),
        workspaces: store.workspaces
          .of(userId)
          .map(({ id, name, private: own }) => ({ id, name, private: own })),
      };
      return preview;
    }
    case "POST /api/pairing/approve": {
      const userId = signedInUser(team, request);
      limited(team, "pairing", request);
      const body = await readJson(request, pairingApproveRequestSchema);
      const pending = pairings.waiting(body.code);
      if (pending === null) throw new ApiRefusal("expired", stillWaiting);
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
      host.computers.paired(paired.runtime.id, paired.runtime.name, {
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
