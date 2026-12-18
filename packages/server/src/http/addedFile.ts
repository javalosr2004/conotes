import type { IncomingMessage, ServerResponse } from "node:http";
import type { WorkspaceHost } from "../workspace/workspaceHost";
import { ApiRefusal, sameOrigin, sendJson } from "./apiMessages";
import { requestedPath } from "./workspaceFiles";

export async function answerAddedFile(
  host: WorkspaceHost,
  userId: string,
  request: IncomingMessage,
  response: ServerResponse,
  prefix: string,
): Promise<void> {
  if (!sameOrigin(request)) {
    throw new ApiRefusal("forbidden", "Requests must come from this site");
  }
  const { pathname } = new URL(request.url ?? "/", "http://localhost");
  const wanted = requestedPath(pathname, prefix);
  if (wanted === null) {
    throw new ApiRefusal("bad-request", "That is not a file name");
  }
  const path = await host.files.add(wanted, request, (at) =>
    host.access.roleAt(userId, at),
  );
  sendJson(response, { path });
}
