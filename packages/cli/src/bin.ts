#!/usr/bin/env node
import { homedir } from "node:os";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { serve } from "./serve";

const usage = "Usage: conotes serve [folder] [--port <number>]";

async function main(args: string[]): Promise<void> {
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
