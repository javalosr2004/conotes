import { randomUUID } from "node:crypto";
import { join } from "node:path";
import {
  findText,
  isArtifactPath,
  readPage,
  schema,
  writePage,
} from "@conotes/core";
import type { PageSource } from "@conotes/core";
import type { RuntimeToServerMessage, ServerMessage } from "@conotes/protocol";
import type { Node } from "prosemirror-model";
import { Transform } from "prosemirror-transform";
import type { Step } from "prosemirror-transform";
import { readTextOrNull } from "../disk/files";
import { writableFile } from "../disk/realTarget";
import { now } from "../chats/chatBook";
import type { Subscriber } from "../sync/livePages";
import { turnAuthor, turnRoleAt, writeRefusal } from "./agentContext";
import type { AgentContext, PageRef, RunningTurn } from "./agentContext";
import { startEdit, type AgentWrites } from "./agentWrites";

type Of<T extends RuntimeToServerMessage["type"]> = Extract<
  RuntimeToServerMessage,
  { type: T }
>;

interface OpenEdit {
  kind: "stream" | "draft";
  turn: RunningTurn;
  editId: string;
  path: string;
  page: PageRef | null;
  find: string | undefined;
  mode: "replace" | "after";
  content: string;
  from: number;
  to: number;
}

function countOf(text: string, find: string): number {
  let count = 0;
  for (
    let index = text.indexOf(find);
    index !== -1 && count < 3;
    index = text.indexOf(find, index + 1)
  ) {
    count += 1;
  }
  return count;
}

function locationProblem(
  text: string | null,
  find: string | undefined,
  path: string,
): string | null {
  if (find === undefined) return null;
  const count = text === null ? 0 : countOf(text, find);
  if (count === 0) return `find matches nothing in ${path}`;
  if (count > 1) {
    return `find matches ${count === 3 ? "3 or more" : String(count)} places in ${path}; include more text around it`;
  }
  return null;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "The edit failed";
}

function codeOf(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : null;
}

export function splice(
  text: string,
  find: string | undefined,
  mode: "replace" | "after",
  content: string,
): string | null {
  if (find === undefined) return content;
  if (countOf(text, find) !== 1) return null;
  const at = text.indexOf(find);
  const end = at + find.length;
  return mode === "after"
    ? text.slice(0, end) + content + text.slice(end)
    : text.slice(0, at) + content + text.slice(end);
}

function spliceAt(
  page: { source: PageSource; doc: Node },
  from: number,
  to: number,
  content: string,
): Node {
  const marker = `conotesedit${randomUUID().replaceAll("-", "")}`;
  const { doc } = page;
  const inline =
    doc.resolve(from).parent.inlineContent &&
    doc.resolve(to).parent.inlineContent;
  const marked = new Transform(doc);
  if (inline) marked.replaceWith(from, to, schema.text(marker));
  else {
    marked.replaceRangeWith(
      from,
      to,
      schema.nodes.paragraph.create(null, schema.text(marker)),
    );
  }
  const text = writePage(page.source, marked.doc);
  return readPage(text.replace(marker, () => content)).markdown.doc;
}

export class LongEdits {
  private readonly open = new Map<string, OpenEdit>();

  constructor(
    private readonly context: AgentContext,
    private readonly writes: AgentWrites,
  ) {}

  async start(turn: RunningTurn, message: Of<"edit.start">): Promise<void> {
    const error = await this.opened(turn, message).catch(errorText);
    if (turn.pageEdit) {
      turn.pageEdit.outcome = error === null ? "opened" : "refused";
      return;
    }
    const address = {
      v: 1,
      chatId: turn.chatId,
      turnId: turn.turnId,
      editId: message.editId,
    } as const;
    this.context.runtimes.send(
      turn.runtimeId,
      error === null
        ? { ...address, type: "edit.opened" }
        : { ...address, type: "edit.refused", error },
    );
  }

  private async opened(
    turn: RunningTurn,
    message: Of<"edit.start">,
  ): Promise<string | null> {
    const refused = writeRefusal(
      turnRoleAt(this.context, turn, message.path),
      message.path,
    );
    if (refused !== null) return refused;
    await writableFile(this.context.folder, message.path);
    const error = locationProblem(
      await this.currentText(message.path),
      message.find,
      message.path,
    );
    if (error === null) {
      await this.openEdit("stream", turn, message, message.mode);
    }
    return error;
  }

  async draft(turn: RunningTurn, message: Of<"edit.draft">): Promise<void> {
    const text = await this.currentText(message.path).catch(
      () => false as const,
    );
    if (
      text === false ||
      writeRefusal(
        turnRoleAt(this.context, turn, message.path),
        message.path,
      ) !== null ||
      locationProblem(text, message.find, message.path) !== null
    ) {
      return;
    }
    await this.openEdit("draft", turn, message, "replace");
  }

  dropDraft(turn: RunningTurn, editId: string): void {
    const edit = this.open.get(editId);
    if (edit?.turn !== turn || edit.kind !== "draft") return;
    this.open.delete(editId);
    this.previewEnded(edit);
  }

  private async currentText(path: string): Promise<string | null> {
    const page = this.writes.page(path);
    const doc =
      page === null
        ? null
        : await this.context.pages.withPage(page.pageId, (live) =>
            Promise.resolve(live),
          );
    if (doc !== null) return writePage(doc.source, doc.doc);
    return readTextOrNull(join(this.context.folder, path)).catch(
      (error: unknown) => {
        if (codeOf(error) === "EISDIR")
          throw new Error(`${path} is not a file`);
        throw error;
      },
    );
  }

  private async openEdit(
    kind: OpenEdit["kind"],
    turn: RunningTurn,
    message: { editId: string; path: string; find?: string | undefined },
    mode: OpenEdit["mode"],
  ): Promise<void> {
    const page = this.writes.page(message.path);
    const live = page === null ? null : this.context.pages.liveDoc(page.pageId);
    const found =
      live === null || message.find === undefined
        ? null
        : findText(live, message.find);
    const lost = live !== null && message.find !== undefined && found === null;
    if (kind === "draft" && lost) return;
    await this.writes.hold(turn, message.path);
    await startEdit(
      this.context,
      turn,
      message.editId,
      message.path,
      kind === "draft" ? "tool" : "stream",
      kind === "draft" ? message.editId : null,
    );
    const range =
      live === null
        ? { from: 0, to: 0 }
        : message.find === undefined
          ? { from: 0, to: live.content.size }
          : found === null
            ? { from: 0, to: 0 }
            : mode === "after"
              ? { from: found.to, to: found.to }
              : found;
    const edit: OpenEdit = {
      kind,
      turn,
      editId: message.editId,
      path: message.path,
      page,
      find: message.find,
      mode,
      content: "",
      ...range,
    };
    this.open.set(message.editId, edit);
    if (page === null) return;
    for (const tab of this.context.pages.subscribers(page.pageId)) {
      tab.send(this.started(edit));
    }
    this.writes.caret(turn, page.pageId, { from: range.from, to: range.from });
  }

  async chunk(turn: RunningTurn, message: Of<"edit.chunk">): Promise<void> {
    const edit = this.open.get(message.editId);
    if (edit?.turn !== turn) return;
    edit.content += message.delta;
    if (!turn.pageEdit)
      await this.context.chats.live(turn.chatId, {
        type: isArtifactPath(edit.path) ? "artifact.writing" : "edit.writing",
        turnId: turn.turnId,
        at: now(),
        editId: edit.editId,
        path: edit.path,
        delta: message.delta,
      });
    if (edit.page === null) return;
    for (const tab of this.context.pages.subscribers(edit.page.pageId)) {
      tab.send({
        v: 1,
        type: "preview.text",
        pageId: edit.page.pageId,
        editId: edit.editId,
        delta: message.delta,
      });
    }
  }

  async end(turn: RunningTurn, editId: string): Promise<void> {
    const edit = this.open.get(editId);
    if (edit?.turn !== turn || edit.kind !== "stream") return;
    this.open.delete(editId);
    if (edit.content.trim() === "") {
      this.previewEnded(edit);
      if (turn.pageEdit) {
        turn.pageEdit.outcome = "applied";
        return;
      }
      await this.context.chats.append(turn.chatId, {
        type: "edit.empty",
        turnId: turn.turnId,
        at: now(),
        editId,
        path: edit.path,
      });
      return;
    }
    const by = { chatId: turn.chatId, turnId: turn.turnId, editId };
    const committed = await this.commit(edit).then(
      (version) => ({ version }),
      (error: unknown) => ({ error: errorText(error) }),
    );
    this.previewEnded(edit);
    if (turn.pageEdit) {
      turn.pageEdit.outcome = "error" in committed ? "rejected" : "applied";
      return;
    }
    if ("error" in committed) {
      await this.context.chats.append(turn.chatId, {
        type: "edit.rejected",
        turnId: turn.turnId,
        at: now(),
        editId,
        path: edit.path,
        reason: committed.error,
      });
      this.context.runtimes.send(turn.runtimeId, {
        v: 1,
        type: "file.result",
        path: edit.path,
        by,
        result: { kind: "rejected", reason: committed.error },
      });
      return;
    }
    const { version } = committed;
    this.writes.changes.wroteText(turn.turnId, editId, edit.content);
    await this.context.chats.append(turn.chatId, {
      type: "edit.applied",
      turnId: turn.turnId,
      at: now(),
      editId,
      path: edit.path,
      version,
    });
    this.context.runtimes.send(turn.runtimeId, {
      v: 1,
      type: "file.result",
      path: edit.path,
      by,
      result: { kind: "applied", version },
    });
  }

  async closeFor(turn: RunningTurn): Promise<void> {
    for (const edit of [...this.open.values()]) {
      if (edit.turn !== turn) continue;
      if (edit.kind === "draft") this.dropDraft(turn, edit.editId);
      else await this.end(turn, edit.editId);
    }
  }

  abortFor(turn: RunningTurn): void {
    for (const edit of [...this.open.values()]) {
      if (edit.turn !== turn) continue;
      this.open.delete(edit.editId);
      this.previewEnded(edit);
    }
  }

  private previewEnded(edit: OpenEdit): void {
    if (edit.page === null) return;
    for (const tab of this.context.pages.subscribers(edit.page.pageId)) {
      tab.send({
        v: 1,
        type: "preview.ended",
        pageId: edit.page.pageId,
        editId: edit.editId,
      });
    }
  }

  subscribed(listener: Subscriber, pageId: string): void {
    for (const edit of this.open.values()) {
      if (edit.page?.pageId !== pageId) continue;
      listener.send(this.started(edit));
      if (edit.content === "") continue;
      listener.send({
        v: 1,
        type: "preview.text",
        pageId,
        editId: edit.editId,
        delta: edit.content,
      });
    }
  }

  mapThrough(pageId: string, steps: readonly Step[]): void {
    for (const edit of this.open.values()) {
      if (edit.page?.pageId !== pageId) continue;
      for (const step of steps) {
        const map = step.getMap();
        edit.from = map.map(edit.from, 1);
        edit.to = Math.max(edit.from, map.map(edit.to, -1));
      }
    }
  }

  private started(edit: OpenEdit): ServerMessage {
    const pageId = edit.page?.pageId ?? "";
    return {
      v: 1,
      type: "preview.started",
      pageId,
      editId: edit.editId,
      turnId: edit.turn.turnId,
      version: this.context.pages.liveVersion(pageId) ?? 0,
      from: edit.from,
      to: edit.to,
    };
  }

  private async commit(edit: OpenEdit): Promise<number | null> {
    const author = turnAuthor(edit.turn, edit.editId);
    if (edit.turn.pageEdit) {
      const path =
        edit.page === null ? edit.path : this.context.pathOf(edit.page.pageId);
      if (
        path === null ||
        writeRefusal(turnRoleAt(this.context, edit.turn, path), path) !== null
      )
        throw new Error("Page access changed");
    }
    if (edit.page !== null) {
      edit.turn.touched.add(edit.page.pageId);
      return this.context.pages.applyAs(edit.page.pageId, author, (page) => {
        const spliced = splice(
          writePage(page.source, page.doc),
          edit.find,
          edit.mode,
          edit.content,
        );
        return spliced === null
          ? spliceAt(page, edit.from, edit.to, edit.content)
          : readPage(spliced).markdown.doc;
      });
    }
    await this.writes.writeFile(edit.turn, edit.editId, edit.path, (before) => {
      const next = splice(before ?? "", edit.find, edit.mode, edit.content);
      if (next === null) {
        throw new Error(
          `${edit.path} changed while you wrote and find no longer matches one place, so nothing was written; read it and try again`,
        );
      }
      return next;
    });
    return null;
  }
}
