import { spawnSync } from "node:child_process";
import { newRunFolder } from "./support/evidence";

const evidence = newRunFolder("e2e");
const args = process.argv
  .slice(2)
  .filter((arg) => arg !== "--")
  .map((arg) => (arg === "--update" ? "--update-snapshots=all" : arg));
const result = spawnSync("playwright", ["test", ...args], {
  stdio: "inherit",
  env: { ...process.env, CONOTES_EVIDENCE: evidence },
});
console.log(`Evidence: ${evidence}`);
process.exitCode = result.status ?? 1;
