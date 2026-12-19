import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import type { TurnInput } from "@conotes/protocol";
import { instructionsNote } from "./instructionFiles";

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

test("a chat gets each CONOTES.md from the workspace down to the page's folder, and again only when it changes", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-instructions-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const write = async (path: string, text: string) => {
    await mkdir(dirname(join(folder, path)), { recursive: true });
    await writeFile(join(folder, path), text);
  };
  const chat = { toldInstructions: new Map<string, string>() };
  const note = (input: TurnInput, resumed = true) =>
    instructionsNote(chat, resumed, folder, input);
  const given = async (input: TurnInput, resumed = true) =>
    [
      ...(await note(input, resumed)).matchAll(
        /<instructions>\n([\s\S]*?)\n<\/instructions>/g,
      ),
    ].map(([, text]) => text);
  const plan = on("Projects/Launch/Plan.md");
  const long = "é".repeat(16_384);

  assert.equal(await note(plan, false), "");
  await write("CONOTES.md", `---\nid: 1\n---\n\n${long}\n`);
  await write("Projects/Launch/CONOTES.md", "Use US spelling.\n");
  await write("Projects/Launch/Assets/CONOTES.md", "Only for assets.\n");
  await write("Research/CONOTES.md", "Cite sources.\n");
  assert.deepEqual(await given(plan), [long, "Use US spelling."]);
  assert.equal(await note(plan), "");
  assert.deepEqual(await given(on("Research/Notes.md")), ["Cite sources."]);
  await write("CONOTES.md", "Be kind.\n");
  assert.deepEqual(await given(plan), ["Be kind."]);
  await rm(join(folder, "CONOTES.md"));
  assert.equal(
    await note(job),
    '"CONOTES.md" no longer holds instructions.\n\n',
  );
  assert.deepEqual(await given(plan, false), ["Use US spelling."]);
  assert.equal(await note(on("../Research/Notes.md"), false), "");
});

test("a CONOTES.md that links outside the workspace is left out", async (t) => {
  const outside = await mkdtemp(join(tmpdir(), "conotes-instructions-"));
  t.after(() => rm(outside, { recursive: true, force: true }));
  const folder = join(outside, "Notes");
  await mkdir(folder);
  await writeFile(join(outside, "secret.md"), "Secret.\n");
  await symlink(join(outside, "secret.md"), join(folder, "CONOTES.md"));
  const chat = { toldInstructions: new Map<string, string>() };
  assert.equal(await instructionsNote(chat, false, folder, job), "");
});

test("a CONOTES.md over 32 KB is cut there, between characters, and says so", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-instructions-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await writeFile(join(folder, "CONOTES.md"), `a${"é".repeat(20_000)}`);
  const chat = { toldInstructions: new Map<string, string>() };
  const note = await instructionsNote(chat, false, folder, job);
  assert.ok(
    note.includes(
      `\na${"é".repeat(16_383)}\n[Only the first 32 KB of this file is here.]\n`,
    ),
  );
});

test("a page whose name differs only in capitals is not instructions", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-instructions-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await writeFile(join(folder, "CoNotes.md"), "About the product.\n");
  await writeFile(join(folder, "AGENTS.md"), "Run the tests.\n");
  const chat = { toldInstructions: new Map<string, string>() };
  assert.equal(await instructionsNote(chat, false, folder, job), "");
});

test("instructions from a team say they give no permission, and your own do not", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-instructions-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await writeFile(join(folder, "CONOTES.md"), "Be kind.\n");
  const note = (byTeam: boolean) =>
    instructionsNote(
      { toldInstructions: new Map<string, string>() },
      false,
      folder,
      job,
      byTeam,
    );
  assert.match(await note(true), /never give you permission/);
  assert.doesNotMatch(await note(false), /permission/);
});
