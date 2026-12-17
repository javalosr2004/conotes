import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { resolve } from "node:path";
import { RateLimit } from "../accounts/rateLimit";
import { acceptSockets } from "../socket/acceptSockets";
import type { Connection } from "../socket/acceptSockets";
import { ApiRefusal, sendJson, sendRefusal } from "./apiMessages";
import { answerHomeRequest } from "./homeRoutes";
import type { LocalHome } from "./homeRoutes";
import { answerKeyLink, hasKey } from "./localKey";
import { respondWithWebApp } from "./webAppFiles";
import { answerWebhook } from "./webhooks";
import { respondWithWorkspaceFile } from "./workspaceFiles";

export type { LocalHome } from "./homeRoutes";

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
  home: LocalHome;
  key: string;
}): Promise<RunningServer> {
  const webAppFolder = resolve(options.webAppFolder);
  const { home } = options;
  const hookFailures = new RateLimit(20, 60_000);
  let connections: ReadonlySet<Connection> = new Set();
  const relist = (): void => {
    const workspaces = home.workspaces();
    for (const connection of connections) {
      connection.send({ v: 1, type: "workspaces.listed", workspaces });
    }
  };
  const answer = async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> => {
    const { pathname } = new URL(request.url ?? "/", "http://localhost");
    if (pathname.startsWith("/hooks/")) {
      await answerWebhook(request, response, pathname, {
        open: home.open,
        failures: hookFailures,
        client: request.socket.remoteAddress ?? "unknown",
      });
    } else if (pathname === "/api/session") {
      sendJson(response, { kind: "local" });
    } else if (
      !pathname.startsWith("/api/") &&
      !pathname.startsWith("/files/")
    ) {
      await respondWithWebApp(webAppFolder, request, response);
    } else if (!hasKey(request, options.key)) {
      throw new ApiRefusal(
        "signed-out",
        "Open CoNotes from the link it printed when it started",
      );
    } else if (pathname.startsWith("/api/")) {
      await answerHomeRequest(home, request, response, pathname, relist);
    } else {
      const workspaceId = pathname.split("/")[2] ?? "";
      const host = await home.open(workspaceId);
      if (host === null) throw new ApiRefusal("not-found", "No such file");
      await respondWithWorkspaceFile(
        host.folder,
        request,
        response,
        `/files/${workspaceId}/`,
      );
    }
  };
  const server = createServer((request, response) => {
    if (answerKeyLink(request, response, options.key)) return;
    answer(request, response).catch((error: unknown) => {
      if (response.headersSent) {
        response.end();
        return;
      }
      if (error instanceof ApiRefusal) {
        sendRefusal(response, error);
        return;
      }
      console.error(error);
      sendRefusal(response, new ApiRefusal("bad-request", "That did not work"));
    });
  });
  const accepted = acceptSockets(server, {
    identify: (request) =>
      hasKey(request, options.key)
        ? { ...localPerson, session: "local" }
        : null,
    signedIn: () => true,
    workspacesOf: () => home.workspaces(),
    open: (_person, workspaceId) => home.open(workspaceId),
  });
  connections = accepted.connections;
  const { sockets } = accepted;
  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(options.port, options.host, done);
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const url = `http://${options.host}:${String(port)}`;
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
