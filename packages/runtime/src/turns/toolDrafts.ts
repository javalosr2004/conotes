import { isMarkdownName, pageBody, StreamedFields } from "@conotes/core";
import type { RuntimeToServerMessage } from "@conotes/protocol";
import { z } from "zod";
import { workspacePath } from "./toolCalls";

export const rawMessageMethod = "_claude/sdkMessage";
export const streamToolInput = {
  claudeCode: { emitRawSDKMessages: [{ type: "stream_event" }] },
};

const throttleMs = 60;
const longestFind = 100_000;
const draftedTools = new Set(["Edit", "Write"]);

const rawMessageSchema = z.object({
  type: z.literal("stream_event"),
  parent_tool_use_id: z.string().nullish(),
  event: z.discriminatedUnion("type", [
    z.object({
      type: z.literal("content_block_start"),
      index: z.number(),
      content_block: z.object({
        type: z.string(),
        id: z.string().optional(),
        name: z.string().optional(),
      }),
    }),
    z.object({
      type: z.literal("content_block_delta"),
      index: z.number(),
      delta: z.object({ partial_json: z.string().optional() }),
    }),
    z.object({ type: z.literal("content_block_stop"), index: z.number() }),
    z.object({ type: z.literal("message_start") }),
    z.object({ type: z.literal("message_stop") }),
  ]),
});

interface Address {
  v: 1;
  chatId: string;
  turnId: string;
}

export interface DraftTurn {
  folder: string;
  address: () => Address;
  send: (message: RuntimeToServerMessage) => void;
}

interface Draft {
  id: string;
  tool: string;
  fields: StreamedFields;
  opened: boolean;
  abandoned: boolean;
  sent: number;
  timer: NodeJS.Timeout | null;
}

interface DraftText {
  path: string;
  find?: string;
  text: string;
}

export class ToolDrafts {
  private readonly streaming = new Map<string, Draft>();
  private readonly drafts = new Map<string, Draft>();

  constructor(private readonly turn: DraftTurn) {}

  raw(message: unknown): void {
    const parsed = rawMessageSchema.safeParse(message).data;
    if (parsed === undefined) return;
    const lane = `${parsed.parent_tool_use_id ?? ""}\n`;
    const { event } = parsed;
    if (event.type === "message_start" || event.type === "message_stop") {
      for (const [key, draft] of this.streaming) {
        if (!key.startsWith(lane)) continue;
        this.streaming.delete(key);
        this.flush(draft);
      }
      return;
    }
    const key = `${lane}${String(event.index)}`;
    if (event.type === "content_block_start") {
      const { type, id, name } = event.content_block;
      if (type !== "tool_use" || id === undefined) return;
      if (name === undefined || !draftedTools.has(name)) return;
      const draft: Draft = {
        id,
        tool: name,
        fields: new StreamedFields(),
        opened: false,
        abandoned: false,
        sent: 0,
        timer: null,
      };
      this.streaming.set(key, draft);
      this.drafts.set(id, draft);
      return;
    }
    const draft = this.streaming.get(key);
    if (draft === undefined) return;
    if (event.type === "content_block_stop") {
      this.streaming.delete(key);
      this.flush(draft);
      return;
    }
    if (event.delta.partial_json === undefined) return;
    draft.fields.push(event.delta.partial_json);
    draft.timer ??= setTimeout(() => {
      draft.timer = null;
      this.flush(draft);
    }, throttleMs);
  }

  settled(id: string, status: "completed" | "failed"): void {
    const draft = this.drafts.get(id);
    if (draft === undefined) return;
    this.drafts.delete(id);
    if (status === "completed") this.flush(draft);
    this.stop(draft);
    if (status === "failed" && draft.opened) {
      this.turn.send({
        ...this.turn.address(),
        type: "edit.dropped",
        editId: id,
      });
    }
  }

  finish(): void {
    for (const draft of this.drafts.values()) this.stop(draft);
    this.drafts.clear();
    this.streaming.clear();
  }

  private stop(draft: Draft): void {
    if (draft.timer !== null) clearTimeout(draft.timer);
    draft.timer = null;
  }

  private flush(draft: Draft): void {
    this.stop(draft);
    if (draft.abandoned) return;
    const drafted = this.textOf(draft);
    if (drafted === null) return;
    if (!draft.opened) {
      draft.opened = true;
      this.turn.send({
        ...this.turn.address(),
        type: "edit.draft",
        editId: draft.id,
        path: drafted.path,
        ...(drafted.find === undefined ? {} : { find: drafted.find }),
      });
    }
    const delta = drafted.text.slice(draft.sent);
    if (delta === "") return;
    draft.sent = drafted.text.length;
    this.turn.send({
      ...this.turn.address(),
      type: "edit.chunk",
      editId: draft.id,
      delta,
    });
  }

  private textOf(draft: Draft): DraftText | null {
    const { fields } = draft;
    const file = fields.fields.get("file_path");
    if (file?.done !== true) return null;
    const path = workspacePath(this.turn.folder, file.text);
    if (path === null) {
      draft.abandoned = true;
      return null;
    }
    if (draft.tool === "Write") {
      const content = fields.fields.get("content");
      if (content === undefined) return null;
      const text = isMarkdownName(path)
        ? pageBody(content.text, content.done)
        : content.text;
      return { path, text };
    }
    const find = fields.fields.get("old_string");
    const replacement = fields.fields.get("new_string");
    if (find?.done !== true || replacement === undefined) return null;
    if (find.text === "" || find.text.length > longestFind) {
      draft.abandoned = true;
      return null;
    }
    return { path, find: find.text, text: replacement.text };
  }
}
