import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { resolve } from "node:path";
import { RateLimit } from "../accounts/rateLimit";
import { acceptSockets } from "../socket/acceptSockets";
import type { WorkspaceHost } from "../workspace/workspaceHost";
import { sendJson } from "./apiMessages";
import { answerKeyLink, hasKey } from "./localKey";
import { respondWithWebApp } from "./webAppFiles";
import { answerWebhook } from "./webhooks";
import { respondWithWorkspaceFile } from "./workspaceFiles";

export interface RunningServer {
  url: string;
  link: string;
  close: () => Promise<void>;
}

export const localPerson = { userId: "local", name: "You" };

export async function startServer(options: {
  webAppFolder: string;
  host: string;
  port: number;
  workspaces: readonly WorkspaceHost[];
  key: string;
}): Promise<RunningServer> {
  const webAppFolder = resolve(options.webAppFolder);
  const filesRoot = options.workspaces[0]?.folder ?? null;
  const workspaces = new Map(options.workspaces.map((host) => [host.id, host]));
  const hookFailures = new RateLimit(20, 60_000);
  const answer = async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> => {
    const { pathname } = new URL(request.url ?? "/", "http://localhost");
    if (pathname.startsWith("/hooks/")) {
      await answerWebhook(request, response, pathname, {
        open: (workspaceId) =>
          Promise.resolve(workspaces.get(workspaceId) ?? null),
        failures: hookFailures,
        client: request.socket.remoteAddress ?? "unknown",
      });
    } else if (pathname === "/api/session") {
      sendJson(response, { kind: "local" });
    } else if (!pathname.startsWith("/files/")) {
      await respondWithWebApp(webAppFolder, request, response);
    } else if (filesRoot === null || !hasKey(request, options.key)) {
      response.writeHead(401).end();
    } else {
      await respondWithWorkspaceFile(filesRoot, request, response);
    }
  };
  const server = createServer((request, response) => {
    if (answerKeyLink(request, response, options.key)) return;
    answer(request, response).catch(() => {
      if (!response.headersSent) response.writeHead(400);
      response.end();
    });
  });
  const { sockets } = acceptSockets(server, {
    identify: (request) =>
      hasKey(request, options.key)
        ? { ...localPerson, session: "local" }
        : null,
    signedIn: () => true,
    workspacesOf: () =>
      options.workspaces.map(({ id, name }) => ({ id, name, private: true })),
    open: (_person, workspaceId) =>
      Promise.resolve(workspaces.get(workspaceId) ?? null),
  });
  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(options.port, options.host, done);
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const url = `http://${options.host}:${port}`;
  return {
    url,
    link: `${url}/?key=${options.key}`,
    close: async () => {
      for (const socket of sockets.clients) socket.terminate();
      sockets.close();
      await new Promise<void>((done) => {
        server.close(() => {
          done();
        });
        server.closeAllConnections();
      });
    },
  };
}
