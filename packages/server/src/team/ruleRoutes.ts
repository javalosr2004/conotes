import type { IncomingMessage, ServerResponse } from "node:http";
import { serverRulesSchema } from "@conotes/protocol";
import { ApiRefusal, readJson, sendJson } from "../http/apiMessages";
import { accessEnded } from "../socket/acceptSockets";
import { signedInUser } from "./accountRoutes";
import type { Team } from "./team";

export const rulesPath = "/api/server/rules";

export async function answerRules(
  team: Team,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const { accounts, rules } = team.store;
  const owner = accounts.isServerOwner(signedInUser(team, request));
  if (request.method === "GET") {
    sendJson(response, owner ? rules.current() : null);
    return;
  }
  if (request.method !== "POST") {
    throw new ApiRefusal("not-found", "No such request");
  }
  if (!owner) {
    throw new ApiRefusal("forbidden", "Only the server's owner can change it");
  }
  rules.set(await readJson(request, serverRulesSchema));
  team.runtimeLinks.reconnectAll();
  for (const { person, close } of team.connections())
    if (person.paired?.chats) close(accessEnded, "Remote agents changed");
  sendJson(response, rules.current());
}
