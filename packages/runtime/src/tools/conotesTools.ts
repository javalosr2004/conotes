import { z } from "zod";
import type { CommentAction } from "@conotes/protocol";
import { workspacePath } from "../turns/toolCalls";
import { rejectionNote } from "../turns/turnRun";
import type { TurnRun } from "../turns/turnRun";

export interface ToolResult {
  text: string;
  isError: boolean;
}

const text = z.string().min(1);

const inputSchemas = {
  edit_start: z.object({
    path: text,
    find: text.optional(),
    mode: z.enum(["replace", "after"]).optional(),
  }),
  edit_end: z.object({}),
  ask: z.object({
    question: text.max(5000),
    choices: z.array(text.max(500)).max(20).optional(),
  }),
  comment: z.discriminatedUnion("action", [
    z.object({ action: z.literal("reply"), threadId: z.uuid(), body: text }),
    z.object({
      action: z.literal("open"),
      path: text,
      find: text,
      body: text,
    }),
    z.object({ action: z.literal("resolve"), threadId: z.uuid() }),
  ]),
  show: z.object({ path: text }),
};

function ok(text: string): ToolResult {
  return { text, isError: false };
}

function failed(text: string): ToolResult {
  return { text, isError: true };
}

function inside(folder: string, path: string): string {
  const relative = workspacePath(folder, path);
  if (relative === null) throw new Error(`${path} is outside the workspace`);
  return relative;
}

async function run(
  turn: TurnRun,
  folder: string,
  name: string,
  input: unknown,
): Promise<ToolResult> {
  switch (name) {
    case "edit_start": {
      const { path, find, mode } = inputSchemas.edit_start.parse(input);
      const target = inside(folder, path);
      const error = await turn.startEdit(target, find, mode ?? "replace");
      return error === null
        ? ok(
            `Everything you write now goes into ${target} until you call edit_end. Write only the content.`,
          )
        : failed(error);
    }
    case "edit_end": {
      inputSchemas.edit_end.parse(input);
      const ended = turn.endEdit();
      if (ended === null)
        return failed("No edit is open. Call edit_start first.");
      const result = await ended.result;
      return result.kind === "applied"
        ? ok(`Applied to ${ended.path}.`)
        : failed(rejectionNote(ended.path, result.reason));
    }
    case "ask": {
      const { question, choices } = inputSchemas.ask.parse(input);
      const answer = await turn.ask(question, choices);
      return answer === null ? failed("The turn was cancelled.") : ok(answer);
    }
    case "comment": {
      const parsed = inputSchemas.comment.parse(input);
      const action: CommentAction =
        parsed.action === "reply"
          ? { kind: "reply", threadId: parsed.threadId, body: parsed.body }
          : parsed.action === "resolve"
            ? { kind: "resolve", threadId: parsed.threadId }
            : {
                kind: "open",
                path: inside(folder, parsed.path),
                find: parsed.find,
                body: parsed.body,
              };
      const result = await turn.comment(action);
      return result.kind === "done"
        ? ok(`Done. The thread is ${result.threadId}.`)
        : failed(result.error);
    }
    case "show": {
      const path = inside(folder, inputSchemas.show.parse(input).path);
      turn.event({ type: "page.shown", path });
      return ok(`Showing ${path}.`);
    }
    default:
      return failed(`CoNotes has no tool named ${name}.`);
  }
}

export async function callConotesTool(
  turn: TurnRun,
  folder: string,
  name: string,
  input: unknown,
): Promise<ToolResult> {
  let result: ToolResult;
  try {
    result = await run(turn, folder, name, input);
  } catch (error) {
    result = failed(
      error instanceof z.ZodError
        ? `The input does not fit ${name}: ${z.prettifyError(error)}`
        : error instanceof Error
          ? error.message
          : "The tool failed",
    );
  }
  const notes = turn.takeNotes();
  return notes === "" ? result : { ...result, text: notes + result.text };
}
