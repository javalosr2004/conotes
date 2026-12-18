import { localKeyAnswerSchema } from "@conotes/protocol";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serveHome } from "conotes";
import { fakeCatalog, sourceToolBridge } from "@conotes/runtime";
import { fakeAgent, lockedAgent } from "./fakeAgent";

export interface HomeApp {
  url: string;
  link: string;
  home: string;
  here: string;
  opened: string[];
  close: () => Promise<void>;
}

export async function startHome(): Promise<HomeApp> {
  const temporary = await realpath(
    await mkdtemp(join(tmpdir(), "conotes-home-")),
  );
  const home = join(temporary, "ana");
  const here = join(home, "Projects");
  await mkdir(here, { recursive: true });
  const opened: string[] = [];
  const app = await serveHome({
    port: 0,
    home,
    here,
    toolBridge: sourceToolBridge(),
    catalog: fakeCatalog(
      {
        agent: fakeAgent,
        locked: lockedAgent,
        narrow: { ...fakeAgent, extraFolders: false },
      },
      join(temporary, "agent"),
    ),
    pollMs: 100,
    openBrowser: (url) => opened.push(url),
  });
  return {
    url: app.url,
    link: app.link,
    home,
    here,
    opened,
    close: async () => {
      await app.close();
      await rm(temporary, { recursive: true, force: true });
    },
  };
}

export async function localHeaders(
  url: string,
): Promise<Record<string, string>> {
  const answer = await fetch(`${url}/api/local/key`, {
    method: "POST",
    headers: { Origin: url },
  });
  const { key } = localKeyAnswerSchema.parse(await answer.json());
  return { "X-CoNotes-Key": key };
}
