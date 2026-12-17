import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { localLinkAnswerSchema } from "@conotes/protocol";
import { conotesHome } from "@conotes/runtime";
import { readOrCreateBrowserKey } from "./browserKey";

const addressFile = (home: string): string =>
  join(conotesHome(home), "local-app");

export async function rememberAddress(
  home: string,
  url: string,
): Promise<{ forget: () => Promise<void> }> {
  await writeFile(addressFile(home), `${url}\n`, { mode: 0o600 });
  return {
    forget: async () => {
      const current = await readFile(addressFile(home), "utf8").catch(() => "");
      if (current.trim() === url) await rm(addressFile(home), { force: true });
    },
  };
}

export async function newOpenLink(home: string): Promise<string | null> {
  const url = (
    await readFile(addressFile(home), "utf8").catch(() => "")
  ).trim();
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) return null;
  const response = await fetch(`${url}/api/local/link`, {
    method: "POST",
    headers: { "X-CoNotes-Key": await readOrCreateBrowserKey(home) },
  }).catch(() => null);
  if (response?.ok !== true) return null;
  const answer = localLinkAnswerSchema.safeParse(await response.json());
  return answer.success ? answer.data.link : null;
}
