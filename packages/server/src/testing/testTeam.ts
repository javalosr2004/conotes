import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after } from "node:test";
import { sessionSchema } from "@conotes/protocol";
import type { ClientMessage, ServerMessage } from "@conotes/protocol";
import { startTeamServer } from "../team/teamServer";
import type { RunningTeamServer } from "../team/teamServer";
import type { ServerUpdates } from "../team/updateRoutes";
import { openTab } from "./socketTab";
import type { Tab } from "./socketTab";

export interface Reply {
  status: number;
  body: Record<string, unknown>;
  setCookie: string | null;
  cookie: string | null;
}

export interface TestTeam {
  url: string;
  data: string;
  server: RunningTeamServer;
  clock: { time: number };
  call: (
    path: string,
    body?: unknown,
    cookie?: string | null,
  ) => Promise<Reply>;
}

function objectOf(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? Object.fromEntries(Object.entries(value))
    : {};
}

export const owner = {
  name: "Ana",
  email: "ana@example.com",
  password: "correct horse battery",
};

export async function startTestTeam(
  options: {
    setupCode?: string;
    trustedProxy?: string;
    clientIpHeader?: string;
    onOwnerSetUp?: (owner: { name: string; email: string }) => void;
    updates?: ServerUpdates;
  } = {},
): Promise<TestTeam> {
  const data = await mkdtemp(join(tmpdir(), "conotes-team-"));
  const web = join(data, "web");
  await mkdir(web);
  await writeFile(join(web, "index.html"), "<!doctype html>");
  const clock = { time: Date.now() };
  const server = await startTeamServer({
    dataFolder: join(data, "data"),
    webAppFolder: web,
    host: "127.0.0.1",
    port: 0,
    setupCode: options.setupCode,
    trustedProxy: options.trustedProxy,
    clientIpHeader: options.clientIpHeader,
    onOwnerSetUp: options.onOwnerSetUp,
    updates: options.updates,
    now: () => clock.time,
    hostOptions: { saveDelayMs: 20, snapshotDelayMs: 600_000 },
  });
  after(async () => {
    await server.close();
    await rm(data, { recursive: true, force: true });
  });
  const call = async (
    path: string,
    body?: unknown,
    cookie: string | null = null,
  ): Promise<Reply> => {
    const response = await fetch(`${server.url}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(cookie === null ? {} : { Cookie: cookie }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    const setCookie = response.headers.get("set-cookie");
    return {
      status: response.status,
      body: text === "" ? {} : objectOf(JSON.parse(text)),
      setCookie,
      cookie: setCookie?.split(";")[0] ?? null,
    };
  };
  return { url: server.url, data: join(data, "data"), server, clock, call };
}

export function setupCodeOf(team: TestTeam): string {
  return team.server.setupLink?.split("#")[1] ?? "";
}

export async function signUpOwner(team: TestTeam): Promise<string> {
  const reply = await team.call("/api/setup", {
    ...owner,
    code: setupCodeOf(team),
  });
  if (reply.cookie === null) throw new Error(JSON.stringify(reply.body));
  return reply.cookie;
}

export async function teamspace(
  team: TestTeam,
  cookie: string,
  files: Record<string, string>,
): Promise<string> {
  const reply = await team.call(
    "/api/workspaces",
    { name: "Team notes" },
    cookie,
  );
  const workspaceId = String(reply.body.workspaceId);
  for (const [path, text] of Object.entries(files)) {
    const target = join(team.data, "workspaces", workspaceId, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, text);
  }
  return workspaceId;
}

export async function member(
  team: TestTeam,
  ownerTab: Tab,
  role: Extract<ClientMessage, { type: "invitation.create" }>["role"],
  person: { name: string; email: string },
): Promise<{ cookie: string; userId: string }> {
  ownerTab.send({ v: 1, type: "invitation.create", role, email: null });
  const { token } = await ownerTab.next("invitation.created");
  const reply = await team.call("/api/invitations/accept", {
    token,
    account: { ...person, password: "a long password" },
  });
  const session = sessionSchema.parse(
    (await team.call("/api/session", undefined, reply.cookie)).body,
  );
  if (session.kind !== "user")
    throw new Error("The invitation did not sign in");
  return { cookie: reply.cookie ?? "", userId: session.user.id };
}

export async function joinedTab(
  team: TestTeam,
  cookie: string,
  workspaceId: string,
  clientId: string,
): Promise<Tab> {
  const tab = await openTab(team.url, cookie);
  await tab.next("workspaces.listed");
  tab.send({ v: 1, type: "workspace.join", workspaceId, clientId });
  await tab.next("workspace.joined");
  await tab.next("myAccess.changed");
  return tab;
}

export async function refusal(
  tab: Tab,
  message: ClientMessage,
): Promise<Extract<ServerMessage, { type: "error" }>["code"]> {
  tab.send(message);
  return (await tab.next("error")).code;
}
