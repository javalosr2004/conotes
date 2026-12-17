import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export interface CliRun {
  link: string;
  close: () => Promise<void>;
}

const builtCli = fileURLToPath(
  new URL("../../packages/cli/dist/conotes.mjs", import.meta.url),
);

export async function conotesInside(
  home: string,
  folder: string,
): Promise<CliRun> {
  const child = spawn(
    process.execPath,
    [builtCli, "--no-open", "--port", "0"],
    {
      cwd: folder,
      env: { ...process.env, CONOTES_HOME: home },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const exited = new Promise<void>((resolve) => {
    child.once("exit", () => {
      resolve();
    });
  });
  let output = "";
  let errors = "";
  child.stderr.on("data", (chunk: Buffer) => {
    errors += chunk.toString();
  });
  const link = await new Promise<string>((resolve, reject) => {
    child.stdout.on("data", (chunk: Buffer) => {
      output += chunk.toString();
      const found = /^Open (\S+)$/m.exec(output)?.[1];
      if (found !== undefined) resolve(found);
    });
    void exited.then(() => {
      reject(new Error(`conotes ended without a link: ${output}${errors}`));
    });
  });
  return {
    link,
    close: async () => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill("SIGTERM");
      await exited;
    },
  };
}
