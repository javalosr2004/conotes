import { join } from "node:path";
import { leftServersFileSchema } from "@conotes/protocol";
import type { LeftServer } from "@conotes/protocol";
import { changeOwnerOnly, readOwnerOnly } from "../settings/jsonFile";
import { conotesHome } from "../settings/runtimeSettings";

function leftServersPath(home: string): string {
  return join(conotesHome(home), "left-servers.json");
}

export async function leftServer(
  home: string,
  runtimeId: string,
): Promise<LeftServer | null> {
  const left = await readOwnerOnly(
    leftServersPath(home),
    leftServersFileSchema,
  );
  return left?.[runtimeId] ?? null;
}

export function recordLeftServer(
  home: string,
  runtimeId: string,
  left: LeftServer | null,
): Promise<void> {
  return changeOwnerOnly(
    leftServersPath(home),
    leftServersFileSchema,
    (known) => {
      const others = Object.fromEntries(
        Object.entries(known ?? {}).filter(([id]) => id !== runtimeId),
      );
      const file = left === null ? others : { ...others, [runtimeId]: left };
      return { file, result: undefined };
    },
  );
}
