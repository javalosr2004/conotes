import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { bridgeTools, toolsUrlEnv } from "@conotes/runtime";
import { requestBackup } from "@conotes/server";
import { computerCommand, computerUsage } from "./computerCommand";
import { connect } from "./connect";
import { workspaceAt } from "./home/workspaceFolders";
import { pluginCommand, pluginUsage } from "./pluginCommand";
import { launchCommand } from "./start/launchCommand";
import { showRunning, startLocal } from "./start/startLocal";
import { localAgentsOnly } from "./start/companyRules";
import { startTeam } from "./start/startTeam";
import { runUntilStopped, shownPath } from "./start/terminal";
import { hideSqliteWarning } from "./sqliteWarning";
import { supervise } from "./updates/supervisor";

const usage = `Usage:
  conotes [--port <number>] [--no-open]
      Starts CoNotes on this computer and opens it in your browser. Inside a
      workspace it opens that workspace; anywhere else it shows your
      workspaces, where you can make one, open a folder of notes or join a
      team server.
  conotes open [--no-open]
      Prints the address of the CoNotes running on this computer, and opens
      it. Any browser on this computer can open it.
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
${pluginUsage}
  conotes mcp
      The CoNotes tools for an agent, with the session's tools address in
      ${toolsUrlEnv}.

Environment:
  PORT                   The port, when --port is not given. Default 4747.
  CONOTES_HOST           The address a team server listens on, when --host is
                         not given. Default 127.0.0.1.
  CONOTES_SETUP_CODE     The one-time setup code of a new team server.
  CONOTES_RELEASES       A folder for the releases a team server's owner
                         installs from its menu. With it set, serve --team
                         runs the newest release there, and goes back to
                         the one before if a new release fails to start.
  npm_config_registry    The npm registry those releases come from. Default
                         https://registry.npmjs.org.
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

Keeping agents on company computers:
  {"localAgentsOnly": true} in this file lets nobody use the computer's agents
  from a team server, after CoNotes starts again:
    macOS    /Library/Application Support/CoNotes/policy.json
    Linux    /etc/conotes/policy.json
    Windows  %ProgramData%\\CoNotes\\policy.json

Hosting a team server:
  Docker   docker run -d -p 4747:4747 -v conotes-data:/data
             -e CONOTES_SETUP_CODE=<code> ghcr.io/javalosr2004/conotes
           Then open http://localhost:4747/setup#<code>. Over the internet,
           serve it through HTTPS: sign-in cookies need it.
  Compose  With docker-compose.yml from github.com/javalosr2004/conotes,
           CONOTES_DOMAIN=notes.example.com docker compose up -d
           runs it behind Caddy, which gets the HTTPS certificate.
  Backups  docker compose exec conotes conotes backup --team /data /backups/<date>
  Tailscale  conotes serve --team <data folder>, then tailscale serve --bg 4747
           serves it over HTTPS to your tailnet only. Set
           CONOTES_TRUSTED_PROXY=127.0.0.1.
`;

function nonEmpty(value: string | undefined): string | undefined {
  return value === "" ? undefined : value;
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

const toolBridge = {
  command: process.execPath,
  args: [...process.execArgv, fileURLToPath(import.meta.url), "mcp"],
};

async function connectTo(
  server: string,
  folder: string | undefined,
  name: string | undefined,
): Promise<void> {
  if (localAgentsOnly()) {
    throw new Error(
      "Your company keeps agents on this computer. Run conotes, then join the server there",
    );
  }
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
  console.log(`Mirroring it in ${shownPath(connected.mirror.folder, home)}`);
  console.log("Remove this computer any time from Computers in the sidebar");
  runUntilStopped(connected.close);
  const ended = await connected.ended;
  if (ended !== "closed") {
    console.error(
      ended === "revoked"
        ? "This computer was removed from the workspace"
        : "This server does not allow remote agents. Run npx conotes to use them on this computer",
    );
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
    if (
      !(await showRunning({ folder: null, home, open: values.open }, false))
    ) {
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
  if (command === "plugin") {
    const outcome = await pluginCommand(home, positionals.slice(1));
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
    console.log(
      `Backed up ${shownPath(resolve(values.team), home)} to ${shownPath(resolve(folder), home)}`,
    );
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
    const releases = nonEmpty(process.env.CONOTES_RELEASES);
    if (releases !== undefined && process.send === undefined) {
      process.exitCode = await supervise(
        resolve(releases),
        { version: version(), app: fileURLToPath(import.meta.url) },
        args,
      );
      return;
    }
    await startTeam(
      resolve(values.team),
      port,
      values.host,
      home,
      releases === undefined
        ? null
        : { folder: resolve(releases), running: version() },
    );
    return;
  }
  await startLocal({
    folder:
      folder === undefined
        ? await workspaceAt(process.cwd(), home)
        : resolve(folder),
    port,
    home,
    open: values.open,
    toolBridge,
  });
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
