import { spawnSync } from "node:child_process";
import { availableParallelism, loadavg } from "node:os";
import { newRunFolder } from "./support/evidence";

const evidence = newRunFolder("e2e");
const args = process.argv
  .slice(2)
  .filter((arg) => arg !== "--")
  .map((arg) => (arg === "--update" ? "--update-snapshots=all" : arg));
if (!args.some((arg) => arg.startsWith("--workers") || arg === "-j")) {
  const cores = availableParallelism();
  const over = Math.max(0, (loadavg()[0] ?? 0) - cores);
  const workers = Math.max(1, Math.floor((cores - over) / 2));
  args.push(`--workers=${String(workers)}`);
}
const result = spawnSync("playwright", ["test", ...args], {
  stdio: "inherit",
  env: { ...process.env, CONOTES_EVIDENCE: evidence },
});
console.log(`Evidence: ${evidence}`);
process.exitCode = result.status ?? 1;
