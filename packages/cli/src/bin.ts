import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { bridgeTools, toolsUrlEnv } from "@conotes/runtime";
import { ApiRefusal, requestBackup } from "@conotes/server";
import { computerCommand, computerUsage } from "./computerCommand";
import { connect } from "./connect";
import { newOpenLink } from "./home/localAddress";
import type { LocalApp } from "./home/localApp";
import { workspaceAt } from "./home/workspaceFolders";
import { openBrowser } from "./openBrowser";
import { serveHome, serveTeam } from "./serve";
import { launchCommand } from "./start/launchCommand";
import { hideSqliteWarning } from "./sqliteWarning";
import { stopOnSignals } from "./stopOnSignals";

const usage = `Usage:
  conotes [--port <number>] [--no-open]
      Starts CoNotes on this computer and opens it in your browser. Inside a
      workspace it opens that workspace; anywhere else it shows your
      workspaces, where you can make one, open a folder of notes or join a
      team server.
  conotes open [--no-open]
      Prints a new link to the CoNotes running on this computer, and opens it.
      Each link works once, for ten minutes.
  conotes serve <folder> [--port <number>] [--no-open]
      Opens a folder of Markdown pages for you alone, on this computer.
  conotes serve --team <data folder> [--port <number>] [--host <address>]
      Runs a team server. A new one prints a setup link holding its one-time
      code, or takes the code from CONOTES_SETUP_CODE.
  conotes backup --team <data folder> <backup folder>
      Copies a team server's data, running or stopped, into a new or empty
      folder outside the data folder. To restore, start a server on the copy:
      conotes serve --team <backup folder>
  conotes connect <server address> [--folder <mirror folder>] [--name <computer name>]
      Pairs this computer with a team server so your agents work in its
      workspaces. The mirror defaults to ~/CoNotes/<workspace name>.
${computerUsage}
  conotes mcp
      The CoNotes tools for an agent, with the session's tools address in
      ${toolsUrlEnv}.

Environment:
  PORT                   The port, when --port is not given. Default 4747.
  CONOTES_HOST           The address a team server listens on, when --host is
                         not given. Default 127.0.0.1.
  CONOTES_SETUP_CODE     The one-time setup code of a new team server.
  CONOTES_PUBLIC_URL     The address people open, such as
                         https://notes.example.com, for the setup link.
  CONOTES_TRUSTED_PROXY  The IP address of the reverse proxy whose
                         X-Forwarded-For names the client.
  CONOTES_CLIENT_IP_HEADER
                         The header in which the host's proxy names the
                         client, such as Fly-Client-IP on Fly.io or
                         X-Real-IP on Railway. Use one of these two only
                         when the server cannot be reached except through
                         that proxy: anyone who reaches it directly can
                         write the header and dodge sign-in limits.

Hosting a team server:
  Docker   docker run -d -p 4747:4747 -v conotes-data:/data
             -e CONOTES_SETUP_CODE=<code> <conotes image>
           Then open http://localhost:4747/setup#<code>. Over the internet,
           serve it through HTTPS: sign-in cookies need it.
  Compose  CONOTES_DOMAIN=notes.example.com docker compose up -d
           runs it behind Caddy, which gets the HTTPS certificate.
  Backups  docker compose exec conotes conotes backup --team /data /backups/<date>
  Tailscale  conotes serve --team <data folder>, then tailscale serve --bg 4747
           serves it over HTTPS to your tailnet only. Set
           CONOTES_TRUSTED_PROXY=127.0.0.1.
`;

function nonEmpty(value: string | undefined): string | undefined {
  return value === "" ? undefined : value;
}

function opensBrowser(wanted: boolean): boolean {
  return wanted && process.env.CI === undefined && process.stdout.isTTY;
}

function version(): string {
  const manifest: unknown = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  );
  return typeof manifest === "object" &&
    manifest !== null &&
    "version" in manifest &&
    typeof manifest.version === "string"
    ? manifest.version
    : "unknown";
}

async function showRunning(
  home: string,
  open: boolean,
  heading?: string,
): Promise<boolean> {
  const link = await newOpenLink(home);
  if (link === null) return false;
  if (heading !== undefined) console.log(heading);
  console.log(`Open ${link}`);
  if (opensBrowser(open)) openBrowser((await newOpenLink(home)) ?? link);
  return true;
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
  console.log("Remove this computer any time from Computers in the sidebar");
  stopOnSignals(connected.close);
  if ((await connected.ended) === "revoked") {
    console.error("This computer was removed from the workspace");
    await connected.close();
    process.exit(1);
  }
}

async function serveLocal(
  folder: string | null,
  port: number,
  home: string,
): Promise<{ app: LocalApp; served: string | null }> {
  const options = { port, home, toolBridge, openBrowser };
  if (folder === null) return { app: await serveHome(options), served: null };
  try {
    return { app: await serveHome({ ...options, folder }), served: folder };
  } catch (error) {
    if (!(error instanceof ApiRefusal) || error.code === "conflict") {
      throw error;
    }
    console.error(error.message);
    return { app: await serveHome(options), served: null };
  }
}

async function startTeam(
  dataFolder: string,
  port: number,
  host: string,
): Promise<void> {
  const server = await serveTeam({
    dataFolder,
    port,
    host,
    setupCode: nonEmpty(process.env.CONOTES_SETUP_CODE),
    trustedProxy: nonEmpty(process.env.CONOTES_TRUSTED_PROXY),
    clientIpHeader: nonEmpty(process.env.CONOTES_CLIENT_IP_HEADER),
    publicUrl: nonEmpty(process.env.CONOTES_PUBLIC_URL),
  });
  console.log(`CoNotes is serving the team data in ${dataFolder}`);
  if (server.setupLink !== null) {
    console.log(`Set up the owner account at ${server.setupLink}`);
    if (
      ["0.0.0.0", "::"].includes(host) &&
      nonEmpty(process.env.CONOTES_PUBLIC_URL) === undefined
    ) {
      console.log(
        "From another computer, replace localhost with this server's address, or set CONOTES_PUBLIC_URL",
      );
    }
  } else {
    console.log(`Open ${server.link}`);
  }
  stopOnSignals(server.close);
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
      port: { type: "string", default: nonEmpty(process.env.PORT) ?? "4747" },
      host: {
        type: "string",
        default: nonEmpty(process.env.CONOTES_HOST) ?? "127.0.0.1",
      },
      help: { type: "boolean", short: "h" },
      team: { type: "string" },
      folder: { type: "string" },
      name: { type: "string" },
      yes: { type: "boolean", short: "y" },
      open: { type: "boolean", default: true },
      version: { type: "boolean" },
    },
    allowNegative: true,
  });
  const [command = "serve", folder] = positionals;
  if (values.help === true || command === "help") {
    console.log(usage);
    return;
  }
  if (values.version === true) {
    console.log(version());
    return;
  }
  const home = process.env.CONOTES_HOME ?? homedir();
  if (command === "open") {
    if (!(await showRunning(home, values.open))) {
      console.error(
        `CoNotes is not running on this computer. Start it with: ${launchCommand()}`,
      );
      process.exitCode = 1;
    }
    return;
  }
  if (command === "computer") {
    const outcome = await computerCommand(
      home,
      positionals.slice(1),
      values.yes === true,
    );
    if (outcome === "usage") console.error(usage);
    if (outcome !== "done") process.exitCode = 1;
    return;
  }
  if (command === "connect" && folder !== undefined) {
    await connectTo(folder, values.folder, values.name);
    return;
  }
  if (
    command === "backup" &&
    values.team !== undefined &&
    folder !== undefined
  ) {
    hideSqliteWarning();
    await requestBackup(resolve(values.team), resolve(folder));
    console.log(`Backed up ${resolve(values.team)} to ${resolve(folder)}`);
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
  if (values.team !== undefined) {
    await startTeam(resolve(values.team), port, values.host);
    return;
  }
  const alreadyRunning = "CoNotes is already running on this computer";
  if (await showRunning(home, values.open, alreadyRunning)) return;
  const start =
    folder === undefined ? await workspaceAt(process.cwd()) : resolve(folder);
  const { app, served } = await serveLocal(start, port, home);
  console.log(
    served === null ? "CoNotes is running" : `CoNotes is serving ${served}`,
  );
  console.log(`Open ${app.openLink()}`);
  if (opensBrowser(values.open)) openBrowser(app.openLink());
  stopOnSignals(app.close);
}

function explained(error: unknown): unknown {
  if (!(error instanceof Error)) return error;
  const code = "code" in error ? error.code : undefined;
  if (code === "EADDRINUSE" && "port" in error) {
    return `Another program is using port ${String(error.port)}. Start CoNotes on another port with --port <number>`;
  }
  if (typeof code === "string" && code.startsWith("ERR_PARSE_ARGS_")) {
    return `${error.message.split(". ")[0] ?? error.message}. Run conotes --help for the commands.`;
  }
  return error.message;
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(explained(error));
  process.exitCode = 1;
});
