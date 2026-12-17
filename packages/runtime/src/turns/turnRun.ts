import { randomUUID } from "node:crypto";
import { dirname } from "node:path";
import {
  RequestError,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionUpdate,
  type ToolCall,
  type ToolCallUpdate,
} from "@agentclientprotocol/sdk";
import type {
  PermissionDefault,
  RuntimeToServerMessage,
  RuntimeTurnEvent,
  ServerToRuntimeMessage,
} from "@conotes/protocol";
import {
  makeCheckedFolders,
  readCheckedText,
  writeCheckedFile,
} from "@conotes/disk";
import type { SessionHandler } from "../agents/agentHost";
import {
  absoluteIn,
  editTargetOf,
  sourcesOf,
  startTool,
  updateTool,
} from "./toolCalls";
import type { TextDiff, ToolState } from "./toolCalls";
import { allInside, rootOf } from "./pathRoots";
import type { Found, Roots } from "./pathRoots";
import { answerOnSharedComputer, checkSharedFile } from "./sharedGuard";
import { writesState } from "./stateWrites";
import type { FolderWatcher } from "../watch/watchFolder";
import { editLanded } from "../watch/writeAttribution";
import { LongEdit } from "./longEdit";
import { ToolDrafts } from "./toolDrafts";

type Message<T extends ServerToRuntimeMessage["type"]> = Extract<
  ServerToRuntimeMessage,
  { type: T }
>;
type FileResult = Message<"file.result">["result"];

export interface TurnContext {
  folder: string;
  mirror: string | undefined;
  confined: boolean;
  places: readonly string[];
  conotes: string;
  send: (message: RuntimeToServerMessage) => void;
  permissionDefault: () => PermissionDefault;
  runtimeWrote: FolderWatcher["runtimeWrote"];
  writing: FolderWatcher["writing"];
  notes: string[];
}

const workspaceKinds = new Set(["read", "edit", "delete", "move"]);
const writingKinds = new Set(["edit", "delete", "move", "execute"]);
const stateRefusal =
  "CoNotes keeps its own files in .conotes; write somewhere else";

export function rejectionNote(path: string, reason: string): string {
  return `Your change to ${path} was rejected: ${reason}.`;
}

type ToolResult = Pick<Message<"tool.result">, "text" | "isError">;
type ToolReply = (result: ToolResult) => void;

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
  private readonly results = new Map<string, (result: FileResult) => void>();
  private readonly serverTools = new Map<string, ToolReply>();
  private latestEdit: string | null = null;
  readonly longEdit = new LongEdit({
    address: () => this.address(),
    send: (message) => {
      this.context.send(message);
    },
    note: (text) => this.context.notes.push(text),
    resultOf: (path, editId) => this.resultOf(path, editId),
    textDelta: (delta) => {
      this.event({ type: "text.delta", delta });
    },
  });
  private readonly drafts: ToolDrafts;
  private readonly cancelling = new AbortController();
  readonly cancelSignal: AbortSignal = this.cancelling.signal;
  cancelled = false;

  constructor(
    readonly chatId: string,
    readonly turnId: string,
    private readonly context: TurnContext,
  ) {
    this.drafts = new ToolDrafts({
      folder: context.folder,
      address: () => this.address(),
      send: (message) => {
        context.send(message);
      },
    });
  }

  handler(): SessionHandler {
    return {
      update: (update) => {
        this.update(update);
      },
      permission: (request) => this.permission(request),
      readFile: async (path) =>
        readCheckedText((await this.located(path, false)).real),
      writeFile: (path, content) => this.writeFile(path, content),
      toolInput: (message) => {
        this.drafts.raw(message);
      },
    };
  }

  takeNotes(): string {
    const notes = this.context.notes.splice(0);
    return notes.length === 0 ? "" : `${notes.join("\n")}\n\n`;
  }

  get folder(): string {
    return this.context.folder;
  }

  get mirror(): string | undefined {
    return this.context.mirror;
  }

  get confined(): boolean {
    return this.context.confined;
  }

  address(): { v: 1; chatId: string; turnId: string } {
    return { v: 1, chatId: this.chatId, turnId: this.turnId };
  }

  event(event: RuntimeTurnEvent): void {
    this.context.send({ ...this.address(), type: "turn.event", event });
  }

  update(update: SessionUpdate): void {
    if (update.sessionUpdate === "agent_message_chunk") {
      const { content } = update;
      if (content.type === "text" && content.text !== "") {
        this.longEdit.text(content.text);
      }
    } else if (update.sessionUpdate === "tool_call") {
      this.toolCall(update);
    } else if (update.sessionUpdate === "tool_call_update") {
      this.toolCallUpdate(update);
    }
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
      this.longEdit.noticed(state.id, state.conotes);
      return;
    }
    if (!this.longEdit.ending()) this.longEdit.close("tool");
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
      this.longEdit.finished(known.id);
      return;
    }
    this.drafts.settled(known.id, status);
    this.event({ type: "step.finished", stepId: known.id, status });
  }

  unclaimedEdits(write: {
    path: string;
    content: string;
    before?: string | null | undefined;
  }): { editId: string; diffs: TextDiff[] }[] {
    return [...this.tools.values()]
      .filter(
        (item) =>
          item.kind === "edit" &&
          !this.claimed.has(item.id) &&
          item.paths.includes(write.path) &&
          item.diffs.some((diff) => editLanded(diff, write)),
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
    if (this.context.confined) {
      return answerOnSharedComputer(tool, request, this.roots(), (event) => {
        this.event(event);
      });
    }
    const policy = this.context.permissionDefault();
    if (
      allowOnce !== undefined &&
      (policy === "allow-all" ||
        (policy === "allow-workspace-changes" &&
          (tool.conotes !== null ||
            (workspaceKinds.has(tool.kind) &&
              (await allInside(tool, this.roots()))))))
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

  async callServerTool(
    name: string,
    input: Record<string, unknown>,
  ): Promise<ToolResult> {
    const requestId = randomUUID();
    const result = new Promise<ToolResult>((resolve) => {
      this.serverTools.set(requestId, resolve);
    });
    this.context.send({
      ...this.address(),
      type: "tool.call",
      requestId,
      name,
      input,
    });
    return result;
  }

  serverToolResult(message: Message<"tool.result">): void {
    const { text, isError } = message;
    this.serverTools.get(message.requestId)?.({ text, isError });
    this.serverTools.delete(message.requestId);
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
    this.cancelling.abort();
    for (const resolve of this.permissions.values()) {
      resolve({ outcome: { outcome: "cancelled" } });
    }
    this.permissions.clear();
    for (const resolve of this.questions.values()) resolve(null);
    this.questions.clear();
    for (const resolve of this.results.values()) {
      resolve({ kind: "rejected", reason: "The turn was cancelled" });
    }
    this.results.clear();
    for (const resolve of this.serverTools.values()) {
      resolve({ text: "The turn was cancelled.", isError: true });
    }
    this.serverTools.clear();
    this.longEdit.cancel();
    this.finish();
  }

  finish(): void {
    this.longEdit.finish();
    this.drafts.finish();
  }

  private resultOf(path: string, editId: string | null): Promise<FileResult> {
    return new Promise((resolve) => {
      this.results.set(`${path}\n${String(editId)}`, resolve);
    });
  }

  private roots(): Roots {
    const { folder, confined, places, conotes } = this.context;
    return { workspace: folder, places: confined ? [] : places, conotes };
  }

  private async located(path: string, writing: boolean): Promise<Found> {
    const absolute = absoluteIn(this.context.folder, path);
    if (this.context.confined) {
      return checkSharedFile(this.roots(), absolute, writing);
    }
    const found = await rootOf(this.roots(), absolute);
    if (found === null) {
      throw RequestError.invalidParams(
        { path },
        "The path is outside the workspace",
      );
    }
    return found;
  }

  private async namesState(paths: readonly string[]): Promise<boolean> {
    for (const path of paths) {
      if (await writesState(this.context.folder, path)) return true;
    }
    return false;
  }

  private async writeFile(path: string, content: string): Promise<void> {
    const found = await this.located(path, true);
    if (found.place) {
      await writeCheckedFile(found.real, content);
      return;
    }
    const editId = this.latestEdit;
    const inside = found.rel;
    if (await writesState(this.context.folder, inside)) {
      throw RequestError.invalidParams({ path: inside }, stateRefusal);
    }
    const result = this.resultOf(inside, editId);
    await makeCheckedFolders(found.realRoot, dirname(found.real));
    const { version, ...before } = await this.context.writing(async () => {
      const known = this.context.runtimeWrote(inside, content);
      await writeCheckedFile(found.real, content);
      return known;
    });
    this.context.send({
      v: 1,
      type: "file.changed",
      path: inside,
      baseVersion: version,
      content,
      ...before,
      by: { chatId: this.chatId, turnId: this.turnId, editId },
    });
    const settled = await result;
    if (settled.kind === "rejected" && !this.cancelled) {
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
