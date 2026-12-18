import { useEffect, useState } from "react";
import { ownerUpdateSchema } from "@conotes/protocol";
import type { ServerUpdate } from "@conotes/protocol";
import { anything, askServer } from "../accounts/accountApi";
import type { Answer } from "../accounts/accountApi";

const updatePath = "/api/server/update";
const checkEvery = 2000;
const giveUpAfter = 180_000;

export async function readServerUpdate(): Promise<ServerUpdate | null> {
  const answer = await askServer(updatePath, undefined, ownerUpdateSchema);
  return answer.ok ? answer.value : null;
}

export function useServerUpdate(signedIn: boolean): ServerUpdate | null {
  const [update, setUpdate] = useState<ServerUpdate | null>(null);
  useEffect(() => {
    if (!signedIn) return;
    let current = true;
    void readServerUpdate().then((found) => {
      if (current) setUpdate(found);
    });
    return () => {
      current = false;
    };
  }, [signedIn]);
  return update;
}

export function startUpdate(version: string): Promise<Answer<object>> {
  return askServer(updatePath, { version }, anything);
}

export async function waitForRestart(
  version: string,
): Promise<ServerUpdate | null> {
  const started = Date.now();
  while (Date.now() - started < giveUpAfter) {
    await new Promise((done) => setTimeout(done, checkEvery));
    const update = await readServerUpdate();
    if (update?.running === version || update?.state === "failed") {
      return update;
    }
  }
  return null;
}
