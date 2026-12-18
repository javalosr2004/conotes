import { createInterface } from "node:readline/promises";
import {
  agentHandoffsSchema,
  permissionDefaultSchema,
} from "@conotes/protocol";
import type { JoinedServerSettings } from "@conotes/protocol";
import {
  ComputerSettings,
  serverOrigin,
  loadConnections,
} from "@conotes/runtime";
import { launchCommand } from "./start/launchCommand";

export const computerUsage = `  conotes computer
      Lists the team servers this computer joined and what each may do here.
      The commands below change that; a running CoNotes picks up each change.
  conotes computer share <server address> on|off
      Shares this computer with that server's workspace, so its members can
      run agents here, or stops sharing it.
  conotes computer limits <server address> on|off [--yes]
      On keeps members' agents to what they can open in the workspace, with
      no commands. Off lets them run without limits, after a warning that
      asks for yes unless --yes is given.
  conotes computer permissions <server address> ask|allow-workspace-changes|allow-all
      Whether agents ask before running commands or changing files, ask only
      outside the workspace, or never ask.
  conotes computer handoffs <server address> 0-50
      How many agent turns agents may start from one thing you did. 0 means
      only people start agents.`;

const unlimitedWarning = `Let members' agents run without limits?
Members' agents will run as you on this computer. They can read any file you
can, run commands, and use your agent sign-ins. Only turn this on for people
you trust with this computer.`;

const onOff = { on: true, off: false } as const;

function summary(
  server: string,
  workspaceName: string,
  settings: JoinedServerSettings,
): string {
  return [
    `${server} (${workspaceName})`,
    `  share        ${settings.shared ? "on" : "off"}`,
    `  limits       ${settings.membersUnlimited ? "off" : "on"}`,
    `  permissions  ${settings.permissionDefault}`,
    `  handoffs     ${String(settings.agentHandoffs)}`,
  ].join("\n");
}

function changeFrom(
  setting: string,
  value: string,
): Partial<JoinedServerSettings> | null {
  const toggle = value === "on" || value === "off" ? onOff[value] : null;
  if (setting === "share" && toggle !== null) return { shared: toggle };
  if (setting === "limits" && toggle !== null) {
    return { membersUnlimited: !toggle };
  }
  const permission = permissionDefaultSchema.safeParse(value);
  if (setting === "permissions" && permission.success) {
    return { permissionDefault: permission.data };
  }
  const handoffs = agentHandoffsSchema.safeParse(Number(value));
  if (setting === "handoffs" && /^\d+$/.test(value) && handoffs.success) {
    return { agentHandoffs: handoffs.data };
  }
  return null;
}

async function confirmedUnlimited(yes: boolean): Promise<boolean> {
  console.log(unlimitedWarning);
  if (yes) return true;
  if (!process.stdin.isTTY) {
    console.error("Run it again with --yes to allow this.");
    return false;
  }
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    const answer = await prompt.question('Type "yes" to allow: ');
    return answer.trim().toLowerCase() === "yes";
  } finally {
    prompt.close();
  }
}

async function joinedServer(
  home: string,
  address: string,
): Promise<{ server: string; workspaceName: string }> {
  const origin = serverOrigin(address);
  const joined = Object.entries(await loadConnections(home))
    .filter(([server]) => serverOrigin(server) === origin)
    .map(([server, { workspaceId, workspaceName }]) => ({
      server,
      workspaceName,
      link: `${origin}/w/${workspaceId}`,
    }));
  const [first, ...others] = joined;
  if (first === undefined) {
    throw new Error(
      `This computer has not joined ${origin}. Join it with: ${launchCommand()} connect ${origin}`,
    );
  }
  const named = joined.find(({ link }) =>
    address.includes(new URL(link).pathname),
  );
  if (named === undefined && others.length > 0) {
    const links = joined.map(
      (item) => `  ${item.link} (${item.workspaceName})`,
    );
    throw new Error(
      `This computer has several workspaces on ${origin}. Name one of them:\n${links.join("\n")}`,
    );
  }
  return named ?? first;
}

export async function computerCommand(
  home: string,
  args: readonly string[],
  yes: boolean,
): Promise<"done" | "declined" | "usage"> {
  const [setting, address, value, ...extra] = args;
  if (setting === undefined) {
    const joined = Object.entries(await loadConnections(home));
    if (joined.length === 0) {
      console.log(
        `This computer has not joined a team server. Join one with: ${launchCommand()} connect <server address>`,
      );
      return "done";
    }
    const computer = await ComputerSettings.of(home);
    for (const [server, connection] of joined) {
      console.log(
        summary(server, connection.workspaceName, computer.allowedFor(server)),
      );
    }
    return "done";
  }
  const change =
    address === undefined || value === undefined || extra.length > 0
      ? null
      : changeFrom(setting, value);
  if (address === undefined || change === null) return "usage";
  const { server, workspaceName } = await joinedServer(home, address);
  const computer = await ComputerSettings.of(home);
  const unlimiting =
    change.membersUnlimited === true &&
    !computer.allowedFor(server).membersUnlimited;
  if (unlimiting && !(await confirmedUnlimited(yes))) return "declined";
  await computer.changeServer(server, change);
  console.log(summary(server, workspaceName, computer.allowedFor(server)));
  return "done";
}
