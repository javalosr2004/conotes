import { renameSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { inFolder } from "./pinnedFolder";

function differOnlyInCapitals(a: string, b: string): boolean {
  const [one, other] = [a.normalize("NFC"), b.normalize("NFC")];
  return one !== other && one.toLowerCase() === other.toLowerCase();
}

export async function otherSpelling(
  root: string,
  path: string,
): Promise<string | null> {
  const expected = join(root, path);
  const real = await realpath(expected).catch(() => null);
  return real !== null && differOnlyInCapitals(real, expected) ? real : null;
}

export async function respellChecked(
  root: string,
  path: string,
  respelled: (from: string, to: string) => void,
): Promise<void> {
  const real = await realpath(join(root, path)).catch(() => null);
  if (real === join(root, path)) return;
  let at = "";
  for (const part of path.split("/")) {
    const to = at === "" ? part : `${at}/${part}`;
    const other = await otherSpelling(root, to);
    if (other !== null && dirname(other) === join(root, at)) {
      const found = basename(other);
      await inFolder(dirname(other), (folder) => {
        folder.act((here) => {
          renameSync(here(found), here(part));
        });
      });
      respelled(at === "" ? found : `${at}/${found}`, to);
    }
    at = to;
  }
}
