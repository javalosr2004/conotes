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

const optionalText = text.optional();

export const conotesToolList = {
  comment: {
    description:
      "Reply to, open or resolve a comment thread. reply needs threadId and body, open needs path, find and body, resolve needs threadId.",
    input: z.object({
      action: z.enum(["reply", "open", "resolve"]),
      threadId: z.uuid().optional(),
      path: optionalText.describe("The page to comment on"),
      find: optionalText.describe("The exact text the comment is about"),
      body: optionalText,
    }),
  },
  ask: {
    description:
      "Ask the person who started the turn a question and wait for their answer.",
    input: z.object({
      question: text.max(5000),
      choices: z.array(text.max(500)).max(20).optional(),
    }),
  },
  show: {
    description: "Open an artifact beside the chat, or bring a page into view.",
    input: z.object({ path: text }),
  },
  edit_start: {
    description:
      "Start a long edit of a page or file. Then write the content as your visible reply text, not in thinking and not as a tool argument, and call edit_end after it. find is the exact text where the edit goes, and mode replace (the default) replaces it while after writes after it. With no find the content replaces the whole file, or creates it.",
    input: z.object({
      path: text,
      find: optionalText,
      mode: z.enum(["replace", "after"]).optional(),
    }),
  },
  edit_end: {
    description:
      "Close the open edit and apply the reply text you wrote since edit_start as one change. Call it after writing the content as visible text.",
    input: z.object({}),
  },
};

function given(
  value: string | undefined,
  field: string,
  action: string,
): string {
  if (value === undefined) throw new Error(`comment ${action} needs ${field}`);
  return value;
}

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
      const { path, find, mode } =
        conotesToolList.edit_start.input.parse(input);
      const target = inside(folder, path);
      const error = await turn.longEdit.start(target, find, mode ?? "replace");
      return error === null
        ? ok(
            `The edit is open. Write the content for ${target} now as your visible reply text, not in thinking and not as a tool argument. Write only the content, then call edit_end.`,
          )
        : failed(error);
    }
    case "edit_end": {
      conotesToolList.edit_end.input.parse(input);
      const ended = await turn.longEdit.end();
      if (ended === null)
        return failed("No edit is open. Call edit_start first.");
      if (ended.kind === "empty") {
        return failed(
          ended.closed
            ? `Nothing was written, so ${ended.path} is unchanged. The edit is closed. To write it, call edit_start again, write the content as your visible reply text, then call edit_end.`
            : `Nothing has been written into ${ended.path} yet, so the edit is still open. Write the content now as your visible reply text, not in thinking and not as a tool argument, then call edit_end again.`,
        );
      }
      const result = await ended.result;
      if (turn.cancelled) return failed("The turn was cancelled.");
      return result.kind === "applied"
        ? ok(`Applied to ${ended.path}.`)
        : failed(rejectionNote(ended.path, result.reason));
    }
    case "ask": {
      const { question, choices } = conotesToolList.ask.input.parse(input);
      const answer = await turn.ask(question, choices);
      return answer === null ? failed("The turn was cancelled.") : ok(answer);
    }
    case "comment": {
      const {
        action: kind,
        threadId,
        path,
        find,
        body,
      } = conotesToolList.comment.input.parse(input);
      const action: CommentAction =
        kind === "reply"
          ? {
              kind,
              threadId: given(threadId, "threadId", kind),
              body: given(body, "body", kind),
            }
          : kind === "resolve"
            ? { kind, threadId: given(threadId, "threadId", kind) }
            : {
                kind,
                path: inside(folder, given(path, "path", kind)),
                find: given(find, "find", kind),
                body: given(body, "body", kind),
              };
      const result = await turn.comment(action);
      return result.kind === "done"
        ? ok(`Done. The thread is ${result.threadId}.`)
        : failed(result.error);
    }
    case "show": {
      const path = inside(folder, conotesToolList.show.input.parse(input).path);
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
