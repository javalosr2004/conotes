import { isServerTool, ToolInputError } from "@conotes/protocol";
import type { ServerToolHandler, ServerToolName } from "@conotes/protocol";
import { RequestError } from "../workspace/requestError";
import type { RunningTurn } from "./agentContext";

export type ServerToolHandlers = Record<
  ServerToolName,
  ServerToolHandler<RunningTurn>
>;

export interface ServerToolResult {
  text: string;
  isError: boolean;
}

export function waitsForPerson(name: string): boolean {
  return name === "propose_plugin";
}

export async function callServerTool(
  handlers: ServerToolHandlers,
  turn: RunningTurn,
  name: string,
  input: unknown,
): Promise<ServerToolResult> {
  if (!isServerTool(name)) {
    return { text: `CoNotes has no tool named ${name}.`, isError: true };
  }
  try {
    return { text: await handlers[name](turn, input), isError: false };
  } catch (error) {
    if (error instanceof ToolInputError) {
      return {
        text: `The input does not fit ${name}: ${error.message}`,
        isError: true,
      };
    }
    if (error instanceof RequestError) {
      return { text: error.message, isError: true };
    }
    console.error(`The CoNotes tool ${name} failed`, error);
    return { text: `The tool ${name} failed.`, isError: true };
  }
}
