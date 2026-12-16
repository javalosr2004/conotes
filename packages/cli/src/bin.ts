#!/usr/bin/env node
import { homedir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { bridgeTools, toolsUrlEnv } from "@conotes/runtime";
import { serve } from "./serve";

const usage = [
  "Usage: conotes serve [folder] [--port <number>]",
  `       conotes mcp, with the session's tools address in ${toolsUrlEnv}`,
].join("\n");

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
    options: { port: { type: "string", default: "4747" } },
  });
  const [command, folder = "."] = positionals;
  const port = Number(values.port);
  if (command !== "serve" || !Number.isInteger(port) || port < 0) {
    console.error(usage);
    process.exitCode = 1;
    return;
  }
  const workspace = resolve(folder);
  const server = await serve({
    folder: workspace,
    port,
    home: process.env.CONOTES_HOME ?? homedir(),
    toolBridge: {
      command: process.execPath,
      args: [...process.execArgv, fileURLToPath(import.meta.url), "mcp"],
    },
  });
  console.log(`CoNotes is serving ${workspace}`);
  console.log(`Open ${server.link}`);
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
