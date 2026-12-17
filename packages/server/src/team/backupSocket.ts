import { createServer, request } from "node:http";
import type { IncomingMessage } from "node:http";
import { rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { backUpStoppedTeam } from "./backup";

const socketName = "backup.sock";
const maxPathBytes = 4096;

async function textOf(message: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of message) {
    if (!Buffer.isBuffer(chunk)) continue;
    size += chunk.length;
    if (size > maxPathBytes) throw new Error("That path is too long");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function answerBackups(
  dataFolder: string,
  backUp: (target: string) => Promise<void>,
): Promise<() => Promise<void>> {
  const path = join(dataFolder, socketName);
  await rm(path, { force: true });
  const server = createServer((incoming, response) => {
    textOf(incoming)
      .then((target) => backUp(target))
      .then(
        () => response.writeHead(200).end(),
        (error: unknown) =>
          response
            .writeHead(500)
            .end(error instanceof Error ? error.message : String(error)),
      );
  });
  try {
    await new Promise<void>((done, fail) => {
      server.once("error", fail);
      server.listen(path, done);
    });
  } catch (error) {
    console.error(
      `Backups need this server stopped: ${error instanceof Error ? error.message : String(error)}`,
    );
    return () => Promise.resolve();
  }
  return async () => {
    await new Promise<void>((done) => {
      server.close(() => {
        done();
      });
    });
    await rm(path, { force: true });
  };
}

function askServer(
  dataFolder: string,
  target: string,
): Promise<"done" | "not-running"> {
  return new Promise((done, fail) => {
    const asking = request(
      { socketPath: join(dataFolder, socketName), method: "POST", path: "/" },
      (response) => {
        textOf(response).then((text) => {
          if (response.statusCode === 200) done("done");
          else fail(new Error(text));
        }, fail);
      },
    );
    asking.on("error", (error) => {
      if (
        "code" in error &&
        ["ENOENT", "ECONNREFUSED"].includes(String(error.code))
      )
        done("not-running");
      else fail(error);
    });
    asking.end(target);
  });
}

export async function requestBackup(
  dataFolder: string,
  target: string,
): Promise<void> {
  const into = resolve(target);
  if ((await askServer(dataFolder, into)) === "not-running") {
    await backUpStoppedTeam(dataFolder, into);
  }
}
