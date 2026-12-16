#!/usr/bin/env node
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { bridgeTools, toolsUrlEnv } from "@conotes/runtime";
import { connect } from "./connect";
import { serve, serveTeam } from "./serve";
import { hideSqliteWarning } from "./sqliteWarning";

const usage = [
  "Usage: conotes serve [folder] [--port <number>]",
  "       conotes serve --team <data folder> [--port <number>] [--host <address>]",
  "       A new team server takes its setup code from CONOTES_SETUP_CODE or prints one",
  "       conotes connect <server address> [--folder <mirror folder>] [--name <computer name>]",
  "       The mirror defaults to ~/CoNotes/<workspace name>",
  `       conotes mcp, with the session's tools address in ${toolsUrlEnv}`,
].join("\n");

function nonEmpty(value: string | undefined): string | undefined {
  return value === "" ? undefined : value;
}

const toolBridge = {
  command: process.execPath,
  args: [...process.execArgv, fileURLToPath(import.meta.url), "mcp"],
};

async function connectTo(
  server: string,
  folder: string | undefined,
  name: string | undefined,
): Promise<void> {
  const home = process.env.CONOTES_HOME ?? homedir();
  const connected = await connect({
    server,
    home,
    mirrorRoot: join(home, "CoNotes"),
    ...(folder === undefined ? {} : { folder: resolve(folder) }),
    ...(name === undefined ? {} : { name }),
    toolBridge,
    showPairing: ({ link, code }) => {
      console.log(`To connect this computer, open ${link}`);
      console.log(`and check that it shows the code ${code}`);
    },
  });
  console.log(
    `Connected to ${connected.connection.workspaceName} as ${connected.connection.owner}`,
  );
  console.log(`Mirroring it in ${connected.mirror.folder}`);
  console.log("Remove this computer any time in Settings, Computers");
  const stop = (): void => {
    connected.close().then(
      () => process.exit(0),
      (error: unknown) => {
        console.error(error);
        process.exit(1);
      },
    );
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  if ((await connected.ended) === "revoked") {
    console.error("This computer was removed from the workspace");
    await connected.close();
    process.exit(1);
  }
}

async function main(args: string[]): Promise<void> {
  if (args[0] === "mcp") {
    const url = process.env[toolsUrlEnv] ?? "";
    if (url === "") {
      console.error(usage);
      process.exitCode = 1;
      return;
    }
    await bridgeTools(url, process.stdin, process.stdout);
    return;
  }
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      port: { type: "string", default: "4747" },
      host: { type: "string", default: "127.0.0.1" },
      team: { type: "string" },
      folder: { type: "string" },
      name: { type: "string" },
    },
  });
  const [command, folder = "."] = positionals;
  if (command === "connect" && positionals.length === 2) {
    await connectTo(folder, values.folder, values.name);
    return;
  }
  const port = Number(values.port);
  if (
    command !== "serve" ||
    !Number.isInteger(port) ||
    port < 0 ||
    (values.team !== undefined && positionals.length > 1)
  ) {
    console.error(usage);
    process.exitCode = 1;
    return;
  }
  hideSqliteWarning();
  const server =
    values.team === undefined
      ? await serve({
          folder: resolve(folder),
          port,
          home: process.env.CONOTES_HOME ?? homedir(),
          toolBridge,
        })
      : await serveTeam({
          dataFolder: resolve(values.team),
          port,
          host: values.host,
          setupCode: nonEmpty(process.env.CONOTES_SETUP_CODE),
          trustedProxy: nonEmpty(process.env.CONOTES_TRUSTED_PROXY),
        });
  console.log(
    `CoNotes is serving ${values.team === undefined ? resolve(folder) : `the team data in ${resolve(values.team)}`}`,
  );
  if ("setupLink" in server && server.setupLink !== null) {
    console.log(`Set up the owner account at ${server.setupLink}`);
  } else {
    console.log(`Open ${server.link}`);
  }
  const stop = (): void => {
    server.close().then(
      () => process.exit(0),
      (error: unknown) => {
        console.error(error);
        process.exit(1);
      },
    );
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
