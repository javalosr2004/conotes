import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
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

const named = (note: string) =>
  [...note.matchAll(/"([^"]+)"/g)].map(([, path]) => path);

test("a chat hears once about each AGENTS.md from the workspace down to the page's folder", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-agents-files-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const add = async (path: string) => {
    await mkdir(dirname(join(folder, path)), { recursive: true });
    await writeFile(join(folder, path), "Be brief.\n");
  };
  const chat = { toldAgentsFiles: new Set<string>() };
  const plan = on("Projects/Launch/Plan.md");
  const note = async (input: TurnInput, resumed = true) =>
    named(await agentsNote(chat, resumed, folder, input));

  assert.deepEqual(await note(plan, false), []);
  await add("AGENTS.md");
  await add("Projects/Launch/AGENTS.md");
  await add("Projects/Launch/Assets/AGENTS.md");
  await add("Research/AGENTS.md");
  assert.deepEqual(await note(plan), [
    "AGENTS.md",
    "Projects/Launch/AGENTS.md",
  ]);
  assert.deepEqual(await note(plan), []);
  assert.deepEqual(await note(on("Research/Notes.md")), ["Research/AGENTS.md"]);
  assert.deepEqual(await note(job, false), ["AGENTS.md"]);
  assert.deepEqual(await note(on("../Outside/Page.md"), false), ["AGENTS.md"]);
});
