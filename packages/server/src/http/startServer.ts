import { createServer } from "node:http";
import { resolve } from "node:path";
import { acceptSockets } from "../socket/acceptSockets";
import type { WorkspaceHost } from "../workspace/workspaceHost";
import { answerKeyLink, hasKey } from "./localKey";
import { respondWithWebApp } from "./webAppFiles";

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
  const server = createServer((request, response) => {
    if (answerKeyLink(request, response, options.key)) return;
    respondWithWebApp(webAppFolder, request, response).catch(() => {
      if (!response.headersSent) response.writeHead(400);
      response.end();
    });
  });
  const workspaces = new Map(options.workspaces.map((host) => [host.id, host]));
  const sockets = acceptSockets(server, workspaces, (request) =>
    hasKey(request, options.key) ? localPerson : null,
  );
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
