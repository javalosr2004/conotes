import { mkdtemp } from "node:fs/promises";
import { join } from "node:path";
import { homeViewSchema } from "@conotes/protocol";
import type { HomeView, JoinedServer } from "@conotes/protocol";
import { fakeCatalog, fakeScenarios, sourceToolBridge } from "@conotes/runtime";
import { startLocalApp } from "../home/localApp";
import type { LocalAppOptions } from "../home/localApp";
import type { LocalApp } from "../home/localApp";
import { localKeyFrom } from "./localKey";
import { eventually } from "./remoteTeam";
import type { RemoteTeam } from "./remoteTeam";

export interface Home {
  app: LocalApp;
  home: string;
  opened: string[];
  view: () => Promise<HomeView>;
  post: (path: string, body: unknown) => Promise<Response>;
}

export async function startHome(
  team: RemoteTeam,
  home?: string,
  options: Pick<LocalAppOptions, "localOnly"> = {},
): Promise<Home> {
  const root = home ?? (await mkdtemp(join(team.root, "home-")));
  const web = join(team.root, "web");
  const opened: string[] = [];
  const app = await startLocalApp({
    port: 0,
    home: root,
    here: root,
    webAppFolder: web,
    toolBridge: sourceToolBridge(),
    catalog: fakeCatalog(
      { agent: { scenario: fakeScenarios.reply } },
      join(root, "agent-state"),
    ),
    pollMs: 20,
    openBrowser: (url) => opened.push(url),
    ...options,
  });
  team.cleanups.push(() => app.close());
  const key = await localKeyFrom(app.url);
  return {
    app,
    home: root,
    opened,
    post: (path, body) =>
      fetch(`${app.url}${path}`, {
        method: "POST",
        headers: { "X-CoNotes-Key": key, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    view: async () =>
      homeViewSchema.parse(
        await (
          await fetch(`${app.url}/api/home`, {
            headers: { "X-CoNotes-Key": key },
          })
        ).json(),
      ),
  };
}

export async function serverIn(
  home: Home,
  state: JoinedServer["state"],
): Promise<JoinedServer> {
  let found: JoinedServer | undefined;
  await eventually(async () => {
    found = (await home.view()).servers.find((item) => item.state === state);
    return found !== undefined;
  }, `a server ${state}`);
  if (found === undefined) throw new Error(`No server ${state}`);
  return found;
}
