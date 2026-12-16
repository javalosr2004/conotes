import { randomUUID } from "node:crypto";
import type {
  RuntimeToServerMessage,
  ServerToRuntimeMessage,
} from "@conotes/protocol";
import { EditNotices } from "./editNotices";
import type { EditTool } from "./editNotices";

type FileResult = Extract<
  ServerToRuntimeMessage,
  { type: "file.result" }
>["result"];
type EditEnd = Extract<RuntimeToServerMessage, { type: "edit.end" }>;
interface Address {
  v: 1;
  chatId: string;
  turnId: string;
}

export interface LongEditTurn {
  address: () => Address;
  send: (message: RuntimeToServerMessage) => void;
  note: (text: string) => void;
  resultOf: (path: string, editId: string) => Promise<FileResult>;
  textDelta: (text: string) => void;
}

export type EditEnding =
  | { kind: "written"; path: string; result: Promise<FileResult> }
  | { kind: "empty"; path: string; closed: boolean };

interface OpenEdit {
  editId: string;
  path: string;
  written: boolean;
  askedForContent: boolean;
}

export class LongEdit {
  private readonly openings = new Map<string, (error: string | null) => void>();
  private readonly notices = new EditNotices(2000);
  private open: OpenEdit | null = null;

  constructor(private readonly turn: LongEditTurn) {}

  noticed(id: string, tool: EditTool): void {
    this.notices.noticed(id, tool);
  }

  finished(id: string): void {
    this.notices.finished(id);
  }

  ending(): boolean {
    return this.open !== null && this.notices.awaiting("edit_end");
  }

  text(text: string): void {
    const open = this.open;
    if (open === null) {
      this.turn.textDelta(text);
      return;
    }
    if (text.trim() !== "") open.written = true;
    this.turn.send({
      ...this.turn.address(),
      type: "edit.chunk",
      editId: open.editId,
      delta: text,
    });
  }

  async start(
    path: string,
    find: string | undefined,
    mode: "replace" | "after",
  ): Promise<string | null> {
    const editId = randomUUID();
    const error = await this.notices.reached(
      "edit_start",
      () => {
        this.close("edit_start");
        const opened = new Promise<string | null>((resolve) => {
          this.openings.set(editId, resolve);
        });
        this.turn.send({
          ...this.turn.address(),
          type: "edit.start",
          editId,
          path,
          ...(find === undefined ? {} : { find }),
          mode,
        });
        return opened;
      },
      Promise.resolve("The turn ended"),
    );
    if (error === null) {
      this.open = { editId, path, written: false, askedForContent: false };
    }
    return error;
  }

  opened(editId: string, error: string | null): void {
    this.openings.get(editId)?.(error);
    this.openings.delete(editId);
  }

  end(): Promise<EditEnding | null> {
    return this.notices.reached(
      "edit_end",
      (): EditEnding | null => {
        const open = this.open;
        if (open === null) return null;
        if (!open.written && !open.askedForContent) {
          open.askedForContent = true;
          return { kind: "empty", path: open.path, closed: false };
        }
        if (!open.written) {
          this.close("edit_end");
          return { kind: "empty", path: open.path, closed: true };
        }
        const result = this.turn.resultOf(open.path, open.editId);
        this.close("edit_end");
        return { kind: "written", path: open.path, result };
      },
      null,
    );
  }

  close(closedBy: EditEnd["closedBy"]): void {
    const open = this.open;
    if (open === null) return;
    this.open = null;
    if (!open.written && (closedBy === "tool" || closedBy === "edit_start")) {
      this.turn.note(
        `Your edit of ${open.path} closed with nothing written, so ${open.path} is unchanged. Write the content as visible reply text before calling another tool.`,
      );
    }
    this.turn.send({
      ...this.turn.address(),
      type: "edit.end",
      editId: open.editId,
      closedBy,
    });
  }

  cancel(): void {
    for (const resolve of this.openings.values()) resolve("The turn ended");
    this.openings.clear();
  }

  finish(): void {
    this.notices.release();
    this.close("turn_end");
  }
}
