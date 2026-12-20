import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { z } from "zod";
import type { FakeAgent } from "../agents/fake/fakeAgentCommand";
import {
  nativeCall,
  nativeScenarios,
  q2Edit,
} from "../agents/fake/nativeScenarios";
import { sessionRecordSchema } from "../agents/fake/scenario";
import { fakeWorkspaceFiles } from "../agents/fake/scenarios";
import { RuntimeHarness } from "../testing/runtimeHarness";

const claude = (scenario: FakeAgent["scenario"]): FakeAgent => ({
  scenario,
  claudeCode: true,
  directWrites: true,
});

async function runTurn(
  agent: FakeAgent,
  files: Record<string, string> = fakeWorkspaceFiles,
  answer: RuntimeHarness["answer"] = () => null,
) {
  const harness = await RuntimeHarness.start({ agent }, files);
  harness.answer = answer;
  const turnId = harness.startTurn(randomUUID(), "agent");
  const ready = await harness.wait("session.ready");
  await harness.wait("turn.ended", (message) => message.turnId === turnId);
  await harness.runtime?.settled();
  const drafted = harness.ofTurn(turnId).flatMap((message) => {
    if (message.type === "edit.draft") {
      return [
        `draft ${message.editId} ${message.path} ${String(message.find)}`,
      ];
    }
    if (message.type === "edit.chunk") return [`chunk ${message.delta}`];
    if (message.type === "edit.dropped") return [`dropped ${message.editId}`];
    return [];
  });
  const record = sessionRecordSchema.parse(
    JSON.parse(
      await readFile(join(harness.stateDir, `${ready.sessionId}.json`), "utf8"),
    ),
  );
  return { harness, turnId, drafted, record };
}

function chunksOf(drafted: readonly string[]): string {
  return drafted
    .filter((line) => line.startsWith("chunk "))
    .map((line) => line.slice("chunk ".length))
    .join("");
}

test("a Claude Code edit streams its new text into a draft at its old text, then lands", async () => {
  const { harness, turnId, drafted } = await runTurn(
    claude({ steps: nativeCall(q2Edit, 6, { pauseMs: 80 }) }),
  );
  assert.equal(drafted[0], "draft toolu_q2 Roadmap.md Ship the editor.");
  assert.ok(drafted.length > 2);
  assert.equal(chunksOf(drafted), q2Edit.newText);
  assert.ok(!drafted.some((line) => line.startsWith("dropped")));
  const messages = harness.ofTurn(turnId);
  const lastChunk = messages.findLastIndex(
    (message) => message.type === "edit.chunk",
  );
  const changed = harness.messages.find(
    (message) => message.type === "file.changed",
  );
  assert.ok(changed?.type === "file.changed");
  assert.deepEqual(changed.by?.editId, "toolu_q2");
  assert.ok(
    harness.messages.indexOf(changed) >
      harness.messages.indexOf(messages[lastChunk] ?? changed),
  );
});

test("a Claude Code deletion drafts at its old text and its write is credited to the edit", async () => {
  const { harness, drafted } = await runTurn(
    claude({
      steps: nativeCall(
        {
          toolCallId: "toolu_cut",
          tool: "Edit",
          path: "Roadmap.md",
          input: {
            file_path: "Roadmap.md",
            old_string: "\n\nShip the editor.",
            new_string: "",
          },
          oldText: "\n\nShip the editor.",
          newText: "",
        },
        4,
      ),
    }),
  );
  assert.equal(drafted[0], "draft toolu_cut Roadmap.md \n\nShip the editor.");
  const changed = harness.messages.flatMap((message) =>
    message.type === "file.changed"
      ? [[message.by?.editId, message.content]]
      : [],
  );
  assert.deepEqual(changed, [["toolu_cut", "## Q1\n"]]);
});

test("a refused Claude Code edit drops its draft", async () => {
  const { drafted } = await runTurn(
    claude(nativeScenarios.refused),
    fakeWorkspaceFiles,
    (message) => {
      if (
        message.type !== "turn.event" ||
        message.event.type !== "permission.asked"
      ) {
        return null;
      }
      return {
        v: 1,
        type: "permission.answer",
        chatId: message.chatId,
        turnId: message.turnId,
        requestId: message.event.requestId,
        optionId: "reject",
      };
    },
  );
  assert.equal(drafted[0], "draft toolu_q2 Roadmap.md Ship the editor.");
  assert.equal(chunksOf(drafted), q2Edit.newText);
  assert.equal(drafted.at(-1), "dropped toolu_q2");
});

test("a Claude Code Write to a page drafts the whole page without its frontmatter", async () => {
  const page = "---\nid: 7\n---\n# Plan\n\nOld.\n";
  const written = '---\nid: 7\n---\n# Plan\n\nNew \\ "text".\n';
  const { drafted } = await runTurn(
    claude({
      steps: nativeCall(
        {
          toolCallId: "toolu_w",
          tool: "Write",
          path: "Plan.md",
          input: { file_path: "Plan.md", content: written },
          newText: written,
        },
        11,
      ),
    }),
    { "Plan.md": page },
  );
  assert.equal(drafted[0], "draft toolu_w Plan.md undefined");
  assert.equal(chunksOf(drafted), '# Plan\n\nNew \\ "text".\n');
});

test("an agent without the raw stream drafts nothing and keeps edit_start", async () => {
  const { drafted, record } = await runTurn({
    scenario: nativeScenarios.edit,
    directWrites: true,
  });
  assert.deepEqual(drafted, []);
  const prompt = record.history.find((step) => step.type === "userText");
  assert.match(prompt?.type === "userText" ? prompt.text : "", /edit_start/);
  assert.deepEqual(await toolNames(record.mcpServers[0]), [
    "add_file",
    "ask",
    "comment",
    "create_from_template",
    "create_job",
    "delete_job",
    "edit_end",
    "edit_start",
    "list_chats",
    "list_jobs",
    "list_plugins",
    "list_trash",
    "move_page",
    "plugin_guide",
    "propose_plugin",
    "read_chat",
    "read_plugin",
    "restore_page",
    "run_job",
    "show",
    "trash_page",
    "update_job",
  ]);
});

test("a Claude Code session is told to write with its own tools and gets no edit_start", async () => {
  const { record } = await runTurn(claude(nativeScenarios.edit));
  const prompt = record.history.find((step) => step.type === "userText");
  const text = prompt?.type === "userText" ? prompt.text : "";
  assert.doesNotMatch(text, /edit_start/);
  assert.match(text, /Write and Edit/);
  assert.deepEqual(await toolNames(record.mcpServers[0]), [
    "add_file",
    "ask",
    "comment",
    "create_from_template",
    "create_job",
    "delete_job",
    "list_chats",
    "list_jobs",
    "list_plugins",
    "list_trash",
    "move_page",
    "plugin_guide",
    "propose_plugin",
    "read_chat",
    "read_plugin",
    "restore_page",
    "run_job",
    "show",
    "trash_page",
    "update_job",
  ]);
});

async function toolNames(server: unknown): Promise<string[]> {
  const { url } = z.object({ url: z.url() }).parse(server);
  const client = new Client({ name: "conotes-test", version: "0.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(url)));
  after(() => client.close());
  const { tools } = await client.listTools();
  return tools.map((tool) => tool.name).sort();
}
