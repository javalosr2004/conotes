import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { ToolCall } from "@agentclientprotocol/sdk";
import { sharedRefusal } from "./sharedGuard";
import { startTool } from "./toolCalls";

async function mirrorBesideOwner(): Promise<{ folder: string; owner: string }> {
  const root = await mkdtemp(join(tmpdir(), "conotes-guard-"));
  after(() => rm(root, { recursive: true, force: true }));
  const folder = join(root, "people", "ben");
  const owner = join(root, "CoNotes", "Team notes");
  await mkdir(join(folder, "Projects"), { recursive: true });
  await mkdir(owner, { recursive: true });
  await writeFile(join(folder, "Plan.md"), "# Plan\n");
  await writeFile(join(owner, "Secret.md"), "# Secret\n");
  await symlink(owner, join(folder, "escape"));
  return { folder, owner };
}

function refusal(
  folder: string,
  call: Partial<ToolCall>,
): Promise<string | null> {
  return sharedRefusal(
    startTool(folder, {
      toolCallId: "t1",
      title: "Tool",
      ...call,
    }),
    { workspace: folder, places: [], conotes: join(folder, ".conotes") },
  );
}

test("on a shared computer, reads and edits inside the person's mirror are allowed", async () => {
  const { folder } = await mirrorBesideOwner();
  const allowed: Partial<ToolCall>[] = [
    { kind: "read", locations: [{ path: join(folder, "Plan.md") }] },
    { kind: "edit", locations: [{ path: join(folder, "Projects/New.md") }] },
    {
      kind: "read",
      locations: [{ path: join(folder, ".claude/settings.json") }],
    },
    { kind: "search", rawInput: { pattern: "Plan", path: folder } },
    { kind: "search", name: "Grep", rawInput: { pattern: "/hooks/" } },
    {
      kind: "search",
      title: 'grep "/hooks/"',
      rawInput: { pattern: "/hooks/" },
    },
    { kind: "other", title: "Show", name: "mcp__conotes__show" },
    { kind: "other", title: "Job", name: "mcp__conotes__create_job" },
    {
      kind: "other",
      title: "Show",
      _meta: { claudeCode: { toolName: "mcp__conotes__show" } },
    },
  ];
  for (const call of allowed) {
    assert.equal(await refusal(folder, call), null, JSON.stringify(call));
  }
});

test("on a shared computer, everything else is refused with a reason", async () => {
  const { folder, owner } = await mirrorBesideOwner();
  const cases: [Partial<ToolCall>, string][] = [
    [{ kind: "execute", title: "ls ~" }, "running commands"],
    [
      { kind: "execute", title: "Show", name: "mcp__conotes__show" },
      "running commands",
    ],
    [
      { kind: "other", title: "mcp__conotes__show" },
      "tools other than CoNotes",
    ],
    [
      {
        kind: "other",
        title: "Load skill: conotes__show",
        name: "Skill",
        rawInput: { skill: "conotes__show" },
      },
      "tools other than CoNotes",
    ],
    [
      { kind: "fetch", title: "Fetch https://example.com" },
      "using the network",
    ],
    [
      { kind: "other", title: "mcp__github__create_issue" },
      "tools other than CoNotes",
    ],
    [
      { kind: "other", title: "Job", name: "mcp__conotes__create_jobs" },
      "tools other than CoNotes",
    ],
    [
      { kind: "switch_mode", title: "Exit plan mode" },
      "changing the agent's mode",
    ],
    [
      { kind: "read", locations: [{ path: join(owner, "Secret.md") }] },
      "files outside your workspace",
    ],
    [
      {
        kind: "read",
        locations: [{ path: join(folder, "escape", "Secret.md") }],
      },
      "files outside your workspace",
    ],
    [
      { kind: "edit", locations: [{ path: join(folder, "escape", "New.md") }] },
      "files outside your workspace",
    ],
    [{ kind: "read" }, "files it does not name"],
    [
      { kind: "read", rawInput: { file_path: "~/.ssh/id_rsa" } },
      "files outside your workspace",
    ],
    [
      { kind: "read", rawInput: { file_path: "$HOME/.ssh/id_rsa" } },
      "files outside your workspace",
    ],
    [
      { kind: "read", locations: [{ path: "%USERPROFILE%\\.ssh" }] },
      "files outside your workspace",
    ],
    [
      { kind: "search", name: "Grep", rawInput: { pattern: "x", path: "~" } },
      "files outside your workspace",
    ],
    [
      { kind: "search", name: "Glob", rawInput: { pattern: "~/**" } },
      "files outside your workspace",
    ],
    [
      {
        kind: "edit",
        locations: [{ path: join(folder, ".claude/settings.json") }],
      },
      "changing hidden files or agent settings",
    ],
    [
      { kind: "edit", rawInput: { file_path: join(folder, ".mcp.json") } },
      "changing hidden files or agent settings",
    ],
    [
      { kind: "edit", rawInput: { file_path: join(folder, "opencode.json") } },
      "changing hidden files or agent settings",
    ],
    [
      { kind: "move", locations: [{ path: join(folder, "Projects/.env") }] },
      "changing hidden files or agent settings",
    ],
    [
      { kind: "search", rawInput: { pattern: "/etc/**" } },
      "files outside your workspace",
    ],
    [
      { kind: "search", name: "Glob", rawInput: { pattern: "/etc/**" } },
      "files outside your workspace",
    ],
    [
      {
        kind: "search",
        name: "Grep",
        rawInput: { pattern: "x", glob: "/etc/*" },
      },
      "files outside your workspace",
    ],
    [{ kind: "think" }, "steps it cannot check"],
  ];
  for (const [call, reason] of cases) {
    assert.equal(await refusal(folder, call), reason, JSON.stringify(call));
  }
});
