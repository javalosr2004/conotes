import { useEffect, useState } from "react";
import { ownerRulesSchema, ownerUpdateSchema } from "@conotes/protocol";
import type { ServerRules, ServerUpdate } from "@conotes/protocol";
import { anything, askServer } from "../accounts/accountApi";
import type { Answer } from "../accounts/accountApi";

export const rulesPath = "/api/server/rules";
const updatePath = "/api/server/update";
const restartCheckEvery = 2000;
const lookEvery = 60 * 60_000;
const giveUpAfter = 180_000;

async function readServerUpdate(path: string): Promise<ServerUpdate | null> {
  const answer = await askServer(path, undefined, ownerUpdateSchema);
  return answer.ok ? answer.value : null;
}

export function checkForUpdate(): Promise<ServerUpdate | null> {
  return readServerUpdate(`${updatePath}?fresh`);
}

export function useServerUpdate(
  signedIn: boolean,
  dialogOpen: boolean,
): ServerUpdate | null {
  const [update, setUpdate] = useState<ServerUpdate | null>(null);
  useEffect(() => {
    if (!signedIn || dialogOpen) return;
    let current = true;
    const look = (): void => {
      void readServerUpdate(updatePath).then((found) => {
        if (current && found !== null) setUpdate(found);
      });
    };
    look();
    const looking = setInterval(look, lookEvery);
    return () => {
      current = false;
      clearInterval(looking);
    };
  }, [signedIn, dialogOpen]);
  return update;
}

export function useServerRules(
  signedIn: boolean,
  dialogOpen: boolean,
): ServerRules | null {
  const [rules, setRules] = useState<ServerRules | null>(null);
  useEffect(() => {
    if (!signedIn || dialogOpen) return;
    let current = true;
    void askServer(rulesPath, undefined, ownerRulesSchema).then((answer) => {
      if (current && answer.ok) setRules(answer.value);
    });
    return () => {
      current = false;
    };
  }, [signedIn, dialogOpen]);
  return rules;
}

export function startUpdate(version: string): Promise<Answer<object>> {
  return askServer(updatePath, { version }, anything);
}

export async function waitForRestart(
  version: string,
): Promise<ServerUpdate | null> {
  const started = Date.now();
  while (Date.now() - started < giveUpAfter) {
    await new Promise((done) => setTimeout(done, restartCheckEvery));
    const update = await readServerUpdate(updatePath);
    if (update?.running === version || update?.state === "failed") {
      return update;
    }
  }
  return null;
}
