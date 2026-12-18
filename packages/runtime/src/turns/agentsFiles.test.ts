import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import type { TurnInput } from "@conotes/protocol";
import { agentsNote } from "./agentsFiles";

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
    agentsNote(chat, resumed, folder, input);
  const given = async (input: TurnInput, resumed = true) =>
    [
      ...(await note(input, resumed)).matchAll(
        /<instructions>\n([\s\S]*?)\n<\/instructions>/g,
      ),
    ].map(([, text]) => text);
  const plan = on("Projects/Launch/Plan.md");
  const long = "é".repeat(16_384);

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
  assert.equal(await agentsNote(chat, false, folder, job), "");
});

test("an AGENTS.md over 32 KB is cut there, between characters, and says so", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-agents-files-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await writeFile(join(folder, "AGENTS.md"), `a${"é".repeat(20_000)}`);
  const chat = { toldAgentsFiles: new Map<string, string>() };
  const note = await agentsNote(chat, false, folder, job);
  assert.ok(
    note.includes(
      `\na${"é".repeat(16_383)}\n[Only the first 32 KB of this file is here.]\n`,
    ),
  );
});
