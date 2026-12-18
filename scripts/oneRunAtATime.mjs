import { spawn } from "node:child_process";
import {
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
  closeSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const heldEnv = "CONOTES_RUN_LOCK_HELD";

export const lockPath =
  process.env.CONOTES_RUN_LOCK ??
  join(homedir(), ".cache", "conotes", "heavy-run.lock");

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

function holder(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

export async function takeLock(path, command, { pollMs = 2000, say } = {}) {
  mkdirSync(dirname(path), { recursive: true });
  let told = false;
  for (;;) {
    try {
      const file = openSync(path, "wx");
      writeFileSync(
        file,
        JSON.stringify({ pid: process.pid, command, since: Date.now() }),
      );
      closeSync(file);
      return;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    const current = holder(path);
    if (current === null || !alive(current.pid)) {
      rmSync(path, { force: true });
      continue;
    }
    if (!told) {
      say?.(
        `Waiting for another test run to finish (pid ${String(current.pid)}: ${current.command})`,
      );
      told = true;
    }
    await sleep(pollMs);
  }
}

export function releaseLock(path) {
  if (holder(path)?.pid === process.pid) rmSync(path, { force: true });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  const nested = process.env[heldEnv] !== undefined;
  if (!nested) {
    await takeLock(lockPath, [command, ...args].join(" "), {
      say: (text) => {
        console.error(text);
      },
    });
  }
  const child = spawn(command, args, {
    stdio: "inherit",
    env: { ...process.env, [heldEnv]: String(process.pid) },
  });
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      child.kill(signal);
    });
  }
  child.on("exit", (code, signal) => {
    if (!nested) releaseLock(lockPath);
    process.exitCode = code ?? (signal === null ? 1 : 128);
  });
}
