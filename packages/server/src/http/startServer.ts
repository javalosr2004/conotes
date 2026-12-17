import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { resolve } from "node:path";
import { RateLimit } from "../accounts/rateLimit";
import { acceptSockets } from "../socket/acceptSockets";
import type { Connection, WorkspaceSummary } from "../socket/acceptSockets";
import {
  localCodeClaimSchema,
  localKeyMessageSchema,
  localLinkRequestSchema,
} from "@conotes/protocol";
import type { LaunchCommand } from "@conotes/protocol";
import { ApiRefusal, readJson, sendJson, sendRefusal } from "./apiMessages";
import { answerHomeRequest } from "./homeRoutes";
import type { LocalHome } from "./homeRoutes";
import { LocalDoor } from "./localDoor";
import { respondWithWebApp } from "./webAppFiles";
import { answerWebhook } from "./webhooks";
import { respondWithWorkspaceFile } from "./workspaceFiles";

export type { LocalHome } from "./homeRoutes";

export interface RunningServer {
  url: string;
  openLink: (path: string) => string;
  close: () => Promise<void>;
}

export const localPerson = { userId: "local", name: "You" };

export async function startServer(options: {
  webAppFolder: string;
  host: string;
  port: number;
  home: LocalHome;
  key: string;
  command: LaunchCommand;
}): Promise<RunningServer> {
  const webAppFolder = resolve(options.webAppFolder);
  const { home } = options;
  const hookFailures = new RateLimit(20, 60_000);
  const door = new LocalDoor(options.key);
  let url = "";
  const workspaces = (): WorkspaceSummary[] =>
    home.workspaces().map((workspace) => ({
      ...workspace,
      filesRoot: `/files/${workspace.id}/${door.filesCapability(workspace.id)}/`,
    }));
  let connections: ReadonlySet<Connection> = new Set();
  const relist = (): void => {
    const listed = workspaces();
    for (const connection of connections) {
      connection.send({ v: 1, type: "workspaces.listed", workspaces: listed });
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
      sendJson(response, { kind: "local", command: options.command });
    } else if (pathname.startsWith("/files/")) {
      const [, , workspaceId = "", capability = ""] = pathname.split("/");
      const host = door.mayReadFiles(workspaceId, capability)
        ? await home.open(workspaceId)
        : null;
      if (host === null) throw new ApiRefusal("not-found", "No such file");
      await respondWithWorkspaceFile(
        host.folder,
        request,
        response,
        `/files/${workspaceId}/${capability}/`,
      );
    } else if (!pathname.startsWith("/api/")) {
      await respondWithWebApp(webAppFolder, request, response);
    } else if (pathname === "/api/local/key") {
      const { code } = await readJson(request, localCodeClaimSchema);
      if (!door.fromThisPage(request)) {
        throw new ApiRefusal("signed-out", "Open this link in a browser.");
      }
      const key = door.claim(code);
      sendJson(
        response,
        key === null
          ? {
              refused: `This link was used or is too old. Run ${options.command} open for a new one.`,
            }
          : { key },
      );
    } else if (!door.hasKey(request)) {
      throw new ApiRefusal(
        "signed-out",
        "This browser has not opened CoNotes on this computer yet.",
      );
    } else if (pathname === "/api/local/link" && request.method === "POST") {
      const { workspaceId } = await readJson(request, localLinkRequestSchema);
      const path = workspaceId === undefined ? "/" : `/w/${workspaceId}`;
      sendJson(response, { link: door.openLink(url, path) });
    } else {
      await answerHomeRequest(home, request, response, pathname, relist);
    }
  };
  const server = createServer((request, response) => {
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
      door.fromThisApp(request) ? { ...localPerson, session: "local" } : null,
    admit: (first) => {
      const message = localKeyMessageSchema.safeParse(first);
      return message.success && door.isKey(message.data.key);
    },
    signedIn: () => true,
    workspacesOf: workspaces,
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
  url = `http://${options.host}:${String(port)}`;
  return {
    url,
    openLink: (path) => door.openLink(url, path),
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
