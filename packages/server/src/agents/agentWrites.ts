import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { isMarkdownName, readPage } from "@conotes/core";
import type {
  RuntimeToServerMessage,
  ServerToRuntimeMessage,
  Writer,
} from "@conotes/protocol";
import { readTextOrNull, writeAtomically } from "../disk/files";
import type { LivePage } from "../sync/livePage";
import { diskAuthor } from "../sync/pageFiles";
import { statePath } from "../workspace/workspaceFolder";
import {
  caretPeer,
  mayHaveWritten,
  turnAuthor,
  writeRefusal,
} from "./agentContext";
import type { AgentContext, PageRef, RunningTurn } from "./agentContext";
import { now } from "../chats/chatBook";
import { findText } from "./docText";
import type { Range } from "./docText";
import type { TurnChanges } from "./turnChanges";
import { snapshotBeforeTurn } from "./turnHistory";

type Of<T extends RuntimeToServerMessage["type"]> = Extract<
  RuntimeToServerMessage,
  { type: T }
>;
type FileResult = Extract<
  ServerToRuntimeMessage,
  { type: "file.result" }
>["result"];

const runtimeUserId = "runtime";

export class AgentWrites {
  constructor(
    private readonly context: AgentContext,
    readonly changes: TurnChanges,
  ) {}

  page(path: string): PageRef | null {
    return isMarkdownName(path) ? this.context.pageAt(path) : null;
  }

  async startEdit(
    turn: RunningTurn,
    editId: string,
    path: string,
    via: "tool" | "stream",
    stepId: string | null,
  ): Promise<void> {
    if (turn.edits.has(editId)) return;
    turn.edits.add(editId);
    await this.context.chats.append(turn.chatId, {
      type: "edit.started",
      turnId: turn.turnId,
      at: now(),
      editId,
      path,
      via,
      stepId,
    });
  }

  async target(turn: RunningTurn, message: Of<"edit.target">): Promise<void> {
    await this.startEdit(
      turn,
      message.editId,
      message.path,
      "tool",
      message.stepId,
    );
    await this.hold(turn, message.path);
    const page = this.page(message.path);
    if (page === null) return;
    const doc = this.context.pages.liveDoc(page.pageId);
    const range =
      doc === null || message.find === undefined
        ? null
        : findText(doc, message.find);
    this.caret(turn, page.pageId, range);
  }

  caret(turn: RunningTurn, pageId: string, range: Range | null): void {
    this.context.broadcast(
      this.context.presence.update(
        pageId,
        caretPeer(turn),
        range === null ? null : { anchor: range.from, head: range.to },
      ),
    );
  }

  async hold(turn: RunningTurn, path: string): Promise<void> {
    const page = this.page(path);
    if (page !== null) {
      if (!turn.holds.has(page.pageId)) {
        const hold = this.context.pages.hold(page.pageId);
        turn.holds.set(page.pageId, hold);
        hold.catch(() => turn.holds.delete(page.pageId));
      }
      await turn.holds.get(page.pageId)?.catch(() => undefined);
      return;
    }
    if (turn.fileBefore.has(path)) return;
    turn.fileBefore.set(
      path,
      await readTextOrNull(join(this.context.folder, path)),
    );
  }

  async fileChanged(
    turns: readonly RunningTurn[],
    writer: RunningTurn | null,
    message: Of<"file.changed">,
  ): Promise<void> {
    if (writer !== null && message.by !== undefined) {
      await this.write(writer, message.by, message);
      return;
    }
    const refusal = turns
      .map((turn) => writeRefusal(turn.role, message.path))
      .find((reason) => reason !== null);
    const only = turns.length === 1 ? turns[0] : undefined;
    if (only !== undefined && mayHaveWritten(only, message.path)) {
      await this.write(
        only,
        { chatId: only.chatId, turnId: only.turnId, editId: randomUUID() },
        message,
      );
    } else if (refusal !== undefined) {
      await this.restore(turns, message.path);
    } else {
      const page = this.page(message.path);
      if (page !== null) {
        await this.context.pages.takeIn(
          page.pageId,
          message.content,
          message.baseVersion,
          diskAuthor(runtimeUserId),
        );
      }
      await this.context.rescan();
    }
  }

  async writeFile(
    turn: RunningTurn,
    editId: string,
    path: string,
    content: string,
  ): Promise<void> {
    await this.hold(turn, path);
    const before = turn.fileBefore.get(path) ?? null;
    await writeAtomically(
      statePath(this.context.folder, "tmp"),
      join(this.context.folder, path),
      content,
      () => {
        this.context.wrote(path, content);
      },
    );
    this.changes.fileChanged(turn.turnId, editId, {
      path,
      before,
      after: content,
    });
    await this.context.rescan();
  }

  async restore(turns: readonly RunningTurn[], path: string): Promise<void> {
    const page = this.page(path);
    if (page !== null && this.context.pages.liveDoc(page.pageId) !== null) {
      await this.context.pages.writeBack(page.pageId);
      return;
    }
    const before = turns
      .map((turn) => turn.fileBefore.get(path))
      .find((content) => content !== undefined);
    if (before === undefined) return;
    if (before === null) {
      await rm(join(this.context.folder, path), { force: true });
      this.context.wrote(path, null);
    } else {
      await writeAtomically(
        statePath(this.context.folder, "tmp"),
        join(this.context.folder, path),
        before,
        () => {
          this.context.wrote(path, before);
        },
      );
    }
    await this.context.rescan();
  }

  private async write(
    turn: RunningTurn,
    by: Writer,
    message: Of<"file.changed">,
  ): Promise<void> {
    const editId = by.editId ?? randomUUID();
    if (turn.writingSteps.get(editId)?.kind === "edit") {
      turn.writingSteps.delete(editId);
    }
    const refusal = writeRefusal(turn.role, message.path);
    if (refusal !== null) {
      await this.restore([turn], message.path);
      await this.context.chats.append(turn.chatId, {
        type: "edit.rejected",
        turnId: turn.turnId,
        at: now(),
        editId,
        path: message.path,
        reason: refusal,
      });
      this.answer(turn, message.path, by, {
        kind: "rejected",
        reason: refusal,
      });
      return;
    }
    const page = this.page(message.path);
    let version: number | null = null;
    if (page !== null) {
      await this.hold(turn, message.path);
      const before = message.before;
      version = await this.context.pages.takeIn(
        page.pageId,
        message.content,
        message.baseVersion,
        turnAuthor(turn, editId),
        true,
        (live) => {
          if (before !== undefined && before !== message.content) {
            this.tookInBefore(turn, editId, live, before);
          }
        },
      );
      turn.touched.add(page.pageId);
    } else {
      const before = turn.fileBefore.get(message.path);
      if (before !== undefined) {
        this.changes.fileChanged(turn.turnId, editId, {
          path: message.path,
          before,
          after: message.content,
        });
      }
      await this.context.rescan();
    }
    await this.context.chats.append(turn.chatId, {
      type: "edit.applied",
      turnId: turn.turnId,
      at: now(),
      editId,
      path: message.path,
      version,
    });
    this.answer(turn, message.path, by, { kind: "applied", version });
  }

  private tookInBefore(
    turn: RunningTurn,
    editId: string,
    page: LivePage,
    before: string,
  ): void {
    const doc = readPage(before).markdown.doc;
    if (!turn.touched.has(page.id)) {
      turn.touched.add(page.id);
      snapshotBeforeTurn(this.context, turn, page, doc, 0);
    }
    this.changes.pageChanged(
      turn.turnId,
      editId,
      { pageId: page.id, path: page.path },
      doc,
      page.disk.doc,
    );
  }

  private answer(
    turn: RunningTurn,
    path: string,
    by: Writer,
    result: FileResult,
  ): void {
    this.context.runtimes.send(turn.runtimeId, {
      v: 1,
      type: "file.result",
      path,
      by,
      result,
    });
  }
}
