import { randomUUID } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  RequestError,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionUpdate,
  type ToolCall,
  type ToolCallUpdate,
} from "@agentclientprotocol/sdk";
import type {
  CommentAction,
  PermissionDefault,
  RuntimeToServerMessage,
  RuntimeTurnEvent,
  ServerToRuntimeMessage,
} from "@conotes/protocol";
import type { SessionHandler } from "../agents/agentHost";
import {
  editTargetOf,
  sourcesOf,
  startTool,
  updateTool,
  workspacePath,
} from "./toolCalls";
import type { TextDiff, ToolState } from "./toolCalls";
import { writesState } from "./stateWrites";
import { EditNotices } from "./editNotices";

type Message<T extends ServerToRuntimeMessage["type"]> = Extract<
  ServerToRuntimeMessage,
  { type: T }
>;
type FileResult = Message<"file.result">["result"];
type EditEnd = Extract<RuntimeToServerMessage, { type: "edit.end" }>;

export interface TurnContext {
  folder: string;
  send: (message: RuntimeToServerMessage) => void;
  permissionDefault: () => PermissionDefault;
  runtimeWrote: (
    path: string,
    content: string,
  ) => { version: number | null; before: string | null };
  notes: string[];
}

const workspaceKinds = new Set(["read", "edit", "delete", "move"]);
const writingKinds = new Set(["edit", "delete", "move", "execute"]);
const stateRefusal =
  "CoNotes keeps its own files in .conotes; write somewhere else";

export function rejectionNote(path: string, reason: string): string {
  return `Your change to ${path} was rejected: ${reason}. The file was restored.`;
}

export class TurnRun {
  private readonly tools = new Map<string, ToolState>();
  private readonly targets = new Map<string, string>();
  private readonly sources = new Set<string>();
  private readonly claimed = new Set<string>();
  private readonly permissions = new Map<
    string,
    (response: RequestPermissionResponse) => void
  >();
  private readonly questions = new Map<
    string,
    (answer: string | null) => void
  >();
  private readonly openings = new Map<string, (error: string | null) => void>();
  private readonly results = new Map<string, (result: FileResult) => void>();
  private readonly comments = new Map<
    string,
    (result: Message<"comment.acted">["result"]) => void
  >();
  private readonly notices = new EditNotices(2000);
  private latestEdit: string | null = null;
  openEdit: { editId: string; path: string } | null = null;
  cancelled = false;

  constructor(
    readonly chatId: string,
    readonly turnId: string,
    private readonly context: TurnContext,
  ) {}

  handler(): SessionHandler {
    return {
      update: (update) => {
        this.update(update);
      },
      permission: (request) => this.permission(request),
      readFile: (path) => readFile(this.absolute(path), "utf8"),
      writeFile: (path, content) => this.writeFile(path, content),
    };
  }

  takeNotes(): string {
    const notes = this.context.notes.splice(0);
    return notes.length === 0 ? "" : `${notes.join("\n")}\n\n`;
  }

  address(): { v: 1; chatId: string; turnId: string } {
    return { v: 1, chatId: this.chatId, turnId: this.turnId };
  }

  event(event: RuntimeTurnEvent): void {
    this.context.send({ ...this.address(), type: "turn.event", event });
  }

  update(update: SessionUpdate): void {
    if (update.sessionUpdate === "agent_message_chunk") {
      if (update.content.type === "text") this.message(update.content.text);
    } else if (update.sessionUpdate === "tool_call") {
      this.toolCall(update);
    } else if (update.sessionUpdate === "tool_call_update") {
      this.toolCallUpdate(update);
    }
  }

  private message(text: string): void {
    if (text === "") return;
    if (this.openEdit === null) {
      this.event({ type: "text.delta", delta: text });
      return;
    }
    this.context.send({
      ...this.address(),
      type: "edit.chunk",
      editId: this.openEdit.editId,
      delta: text,
    });
  }

  private toolCall(call: ToolCall): void {
    const known = this.tools.get(call.toolCallId);
    if (known !== undefined) {
      this.toolChanged(
        known,
        updateTool(this.context.folder, known, call),
        call,
      );
      return;
    }
    const state = startTool(this.context.folder, call);
    this.tools.set(state.id, state);
    if (state.conotes === "edit_start" || state.conotes === "edit_end") {
      this.notices.noticed(state.id, state.conotes);
      return;
    }
    this.closeEdit("tool");
    this.event({
      type: "step.started",
      stepId: state.id,
      title: state.title,
      kind: state.kind,
      paths: state.paths,
    });
    if (state.kind === "edit") this.latestEdit = state.id;
    this.afterTool(state, call);
  }

  private toolCallUpdate(update: ToolCallUpdate): void {
    const known = this.tools.get(update.toolCallId);
    if (known === undefined) return;
    this.toolChanged(
      known,
      updateTool(this.context.folder, known, update),
      update,
    );
    const status = update.status;
    if (status !== "completed" && status !== "failed") return;
    if (known.conotes === "edit_start" || known.conotes === "edit_end") {
      this.notices.finished(known.id);
      return;
    }
    this.event({ type: "step.finished", stepId: known.id, status });
  }

  unclaimedEdits(
    path: string,
    content: string,
  ): { editId: string; diffs: TextDiff[] }[] {
    return [...this.tools.values()]
      .filter(
        (item) =>
          item.kind === "edit" &&
          !this.claimed.has(item.id) &&
          item.paths.includes(path) &&
          item.diffs.some((diff) => content.includes(diff.newText)),
      )
      .map((item) => ({ editId: item.id, diffs: item.diffs }));
  }

  claim(editId: string): void {
    this.claimed.add(editId);
  }

  async permission(
    request: RequestPermissionRequest,
  ): Promise<RequestPermissionResponse> {
    const tracked = this.tools.get(request.toolCall.toolCallId);
    const tool =
      tracked === undefined
        ? startTool(this.context.folder, {
            ...request.toolCall,
            title: request.toolCall.title ?? "Tool",
            kind: request.toolCall.kind ?? "other",
            status: request.toolCall.status ?? "pending",
            content: request.toolCall.content ?? [],
            locations: request.toolCall.locations ?? [],
          })
        : updateTool(this.context.folder, tracked, request.toolCall);
    if (writingKinds.has(tool.kind) && (await this.namesState(tool.paths))) {
      throw RequestError.invalidParams({ paths: tool.paths }, stateRefusal);
    }
    const allowOnce = request.options.find(
      (option) => option.kind === "allow_once",
    );
    const policy = this.context.permissionDefault();
    const insideWorkspace =
      workspaceKinds.has(tool.kind) && tool.paths.length > 0 && !tool.outside;
    if (
      allowOnce !== undefined &&
      (policy === "allow-all" ||
        (policy === "allow-workspace-changes" && insideWorkspace))
    ) {
      return { outcome: { outcome: "selected", optionId: allowOnce.optionId } };
    }
    if (this.cancelled) return { outcome: { outcome: "cancelled" } };
    const requestId = randomUUID();
    const answered = new Promise<RequestPermissionResponse>((resolve) => {
      this.permissions.set(requestId, resolve);
    });
    this.event({
      type: "permission.asked",
      requestId,
      title: tool.title,
      stepId: tracked === undefined ? null : tracked.id,
      options: request.options.slice(0, 8).map((option) => ({
        optionId: option.optionId.slice(0, 200),
        name: option.name.slice(0, 200) || option.kind,
        kind: option.kind,
      })),
    });
    return answered;
  }

  answerPermission(requestId: string, optionId: string): void {
    this.permissions.get(requestId)?.({
      outcome: { outcome: "selected", optionId },
    });
    this.permissions.delete(requestId);
  }

  async ask(
    question: string,
    choices: string[] | undefined,
  ): Promise<string | null> {
    if (this.cancelled) return null;
    const questionId = randomUUID();
    const answered = new Promise<string | null>((resolve) => {
      this.questions.set(questionId, resolve);
    });
    this.event({
      type: "question.asked",
      questionId,
      text: question,
      ...(choices === undefined ? {} : { choices }),
    });
    return answered;
  }

  answerQuestion(questionId: string, answer: string): void {
    this.questions.get(questionId)?.(answer);
    this.questions.delete(questionId);
  }

  async comment(
    action: CommentAction,
  ): Promise<Message<"comment.acted">["result"]> {
    const requestId = randomUUID();
    const acted = new Promise<Message<"comment.acted">["result"]>((resolve) => {
      this.comments.set(requestId, resolve);
    });
    this.context.send({
      ...this.address(),
      type: "comment.act",
      requestId,
      action,
    });
    return acted;
  }

  commentActed(message: Message<"comment.acted">): void {
    this.comments.get(message.requestId)?.(message.result);
    this.comments.delete(message.requestId);
  }

  async startEdit(
    path: string,
    find: string | undefined,
    mode: "replace" | "after",
  ): Promise<string | null> {
    const editId = randomUUID();
    const error = await this.notices.reached(
      "edit_start",
      () => {
        this.closeEdit("edit_start");
        const opened = new Promise<string | null>((resolve) => {
          this.openings.set(editId, resolve);
        });
        this.context.send({
          ...this.address(),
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
    if (error === null) this.openEdit = { editId, path };
    return error;
  }

  editOpened(editId: string, error: string | null): void {
    this.openings.get(editId)?.(error);
    this.openings.delete(editId);
  }

  private closeEdit(closedBy: EditEnd["closedBy"]): void {
    const open = this.openEdit;
    if (open === null) return;
    this.openEdit = null;
    this.context.send({
      ...this.address(),
      type: "edit.end",
      editId: open.editId,
      closedBy,
    });
  }

  endEdit(): Promise<{ path: string; result: Promise<FileResult> } | null> {
    return this.notices.reached(
      "edit_end",
      () => {
        const open = this.openEdit;
        if (open === null) return null;
        const result = this.resultOf(open.path, open.editId);
        this.closeEdit("edit_end");
        return { path: open.path, result };
      },
      null,
    );
  }

  fileResult(message: Message<"file.result">): void {
    const key = `${message.path}\n${String(message.by.editId)}`;
    const waiting = this.results.get(key);
    if (waiting !== undefined) {
      this.results.delete(key);
      waiting(message.result);
      return;
    }
    if (message.result.kind === "rejected") {
      this.context.notes.push(
        rejectionNote(message.path, message.result.reason),
      );
    }
  }

  cancel(): void {
    this.cancelled = true;
    for (const resolve of this.permissions.values()) {
      resolve({ outcome: { outcome: "cancelled" } });
    }
    this.permissions.clear();
    for (const resolve of this.questions.values()) resolve(null);
    this.questions.clear();
    for (const resolve of this.openings.values()) resolve("The turn ended");
    this.openings.clear();
    this.finish();
  }

  finish(): void {
    this.notices.release();
    this.closeEdit("turn_end");
  }

  private resultOf(path: string, editId: string | null): Promise<FileResult> {
    return new Promise((resolve) => {
      this.results.set(`${path}\n${String(editId)}`, resolve);
    });
  }

  private absolute(path: string): string {
    return join(this.context.folder, this.relative(path));
  }

  private relative(path: string): string {
    const inside = workspacePath(this.context.folder, path);
    if (inside === null) {
      throw RequestError.invalidParams(
        { path },
        "The path is outside the workspace",
      );
    }
    return inside;
  }

  private async namesState(paths: readonly string[]): Promise<boolean> {
    for (const path of paths) {
      if (await writesState(this.context.folder, path)) return true;
    }
    return false;
  }

  private async writeFile(path: string, content: string): Promise<void> {
    const inside = this.relative(path);
    if (await writesState(this.context.folder, inside)) {
      throw RequestError.invalidParams({ path: inside }, stateRefusal);
    }
    const editId = this.latestEdit;
    const result = this.resultOf(inside, editId);
    await mkdir(dirname(this.absolute(inside)), { recursive: true });
    const known = this.context.runtimeWrote(inside, content);
    await writeFile(this.absolute(inside), content);
    this.context.send({
      v: 1,
      type: "file.changed",
      path: inside,
      baseVersion: known.version,
      content,
      ...(known.before === null ? {} : { before: known.before }),
      by: { chatId: this.chatId, turnId: this.turnId, editId },
    });
    const settled = await result;
    if (settled.kind === "rejected") {
      throw RequestError.internalError(
        { path: inside },
        rejectionNote(inside, settled.reason),
      );
    }
  }

  private toolChanged(
    before: ToolState,
    after: ToolState,
    call: Parameters<typeof sourcesOf>[1],
  ): void {
    this.tools.set(after.id, after);
    if (after.conotes === "edit_start" || after.conotes === "edit_end") return;
    if (
      after.title !== before.title ||
      after.paths.join("\n") !== before.paths.join("\n")
    ) {
      this.event({
        type: "step.updated",
        stepId: after.id,
        title: after.title,
        paths: after.paths,
      });
    }
    this.afterTool(after, call);
  }

  private afterTool(
    state: ToolState,
    call: Parameters<typeof sourcesOf>[1],
  ): void {
    const target = editTargetOf(state);
    const key = JSON.stringify(target);
    if (target !== null && this.targets.get(state.id) !== key) {
      this.targets.set(state.id, key);
      this.context.send({
        ...this.address(),
        type: "edit.target",
        editId: state.id,
        stepId: state.id,
        ...target,
      });
    }
    for (const source of sourcesOf(state, call)) {
      if (this.sources.has(source.url)) continue;
      this.sources.add(source.url);
      this.event(source);
    }
  }
}
