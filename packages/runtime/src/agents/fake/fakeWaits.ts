import { access, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { ScenarioStep } from "./scenario";

type Wait = Extract<ScenarioStep, { type: "pause" | "hold" }>;

const releasedPath = (stateDir: string, name: string): string =>
  join(stateDir, `released-${name}`);

export async function releaseHold(
  stateDir: string,
  name: string,
): Promise<void> {
  await mkdir(stateDir, { recursive: true });
  await writeFile(releasedPath(stateDir, name), "");
}

async function released(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

export async function waitOut(
  step: Wait,
  stateDir: string | undefined,
  signal: AbortSignal,
): Promise<undefined> {
  const pause = (ms: number): Promise<void> =>
    sleep(ms, undefined, { signal }).catch(() => undefined);
  if (step.type === "pause") {
    await pause(step.ms);
    return;
  }
  if (stateDir === undefined) throw new Error("A hold needs a state folder");
  const path = releasedPath(stateDir, step.name);
  while (!signal.aborted && !(await released(path))) await pause(20);
}
