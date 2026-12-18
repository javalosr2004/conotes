import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import type { TurnInput } from "@conotes/protocol";
import { agentsNote } from "./agentsFiles";
import { ChatSessions } from "./chatSessions";
import { turnNotes } from "./turnPrompt";

const job: TurnInput = {
  kind: "job",
  job: "Digest",
  prompt: "Summarize.",
  scheduled: true,
};

function on(path: string): TurnInput {
  return {
    kind: "message",
    text: "Fix the typo",
    page: { pageId: "00000000-0000-4000-8000-000000000001", path },
    selection: null,
  };
}

test("a chat gets each AGENTS.md from the workspace down to the page's folder, and again only when it changes", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-agents-files-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const write = async (path: string, text: string) => {
    await mkdir(dirname(join(folder, path)), { recursive: true });
    await writeFile(join(folder, path), text);
  };
  const chat = { toldAgentsFiles: new Map<string, string>() };
  const note = (input: TurnInput, resumed = true) =>
    agentsNote(chat, resumed, folder, input, 0);
  const given = async (input: TurnInput, resumed = true) =>
    [
      ...(await note(input, resumed)).matchAll(
        /<instructions>\n([\s\S]*?)\n<\/instructions>/g,
      ),
    ].map(([, text]) => text);
  const plan = on("Projects/Launch/Plan.md");
  const long = "Be brief. ".repeat(5000).trim();

  assert.equal(await note(plan, false), "");
  await write("AGENTS.md", `---\nid: 1\n---\n\n${long}\n`);
  await write("Projects/Launch/AGENTS.md", "Use US spelling.\n");
  await write("Projects/Launch/Assets/AGENTS.md", "Only for assets.\n");
  await write("Research/AGENTS.md", "Cite sources.\n");
  assert.deepEqual(await given(plan), [long, "Use US spelling."]);
  assert.equal(await note(plan), "");
  assert.deepEqual(await given(on("Research/Notes.md")), ["Cite sources."]);
  await write("AGENTS.md", "Be kind.\n");
  assert.deepEqual(await given(plan), ["Be kind."]);
  await rm(join(folder, "AGENTS.md"));
  assert.equal(
    await note(job),
    '"AGENTS.md" no longer holds instructions.\n\n',
  );
  assert.deepEqual(await given(plan, false), ["Use US spelling."]);
  assert.equal(await note(on("../Research/Notes.md"), false), "");
});

test("an AGENTS.md that links outside the workspace is left out", async (t) => {
  const outside = await mkdtemp(join(tmpdir(), "conotes-agents-files-"));
  t.after(() => rm(outside, { recursive: true, force: true }));
  const folder = join(outside, "Notes");
  await mkdir(folder);
  await writeFile(join(outside, "secret.md"), "Secret.\n");
  await symlink(join(outside, "secret.md"), join(folder, "AGENTS.md"));
  const chat = { toldAgentsFiles: new Map<string, string>() };
  assert.equal(await agentsNote(chat, false, folder, job, 0), "");
});

test("Codex is not given again the AGENTS.md it loads itself", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-agents-files-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const root = join(folder, "AGENTS.md");
  await mkdir(join(folder, "Projects"));
  await writeFile(root, "Be brief.\n");
  await writeFile(join(folder, "Projects", "AGENTS.md"), "Cite sources.\n");
  const noteFor = (agent: string, cwd = folder) => {
    const chat = new ChatSessions().of("chat");
    chat.agent = agent;
    const where = { cwd, extraFolders: [], files: [] };
    return (resumed: boolean) =>
      turnNotes(chat, { resumed }, where, { folder }, on("Projects/Plan.md"));
  };
  const codex = noteFor("codex");
  const first = await codex(false);
  assert.doesNotMatch(first, /Be brief/);
  assert.match(first, /Cite sources/);
  assert.equal(await codex(true), "");
  await writeFile(root, "Be kind.\n");
  assert.match(await codex(true), /Be kind/);
  assert.match(await noteFor("claude-code")(false), /Be kind/);
  assert.match(await noteFor("codex", tmpdir())(false), /Be kind/);
  await writeFile(root, "Be kind.\n".repeat(4000));
  assert.match(await noteFor("codex")(false), /Be kind/);
});
