#!/usr/bin/env node
import { nodeVersionProblem } from "./nodeVersion";

const problem = nodeVersionProblem(process.versions.node);
if (problem === null) {
  void import(new URL("./app.mjs", import.meta.url).href);
} else {
  console.error(problem);
  process.exitCode = 1;
}
