import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { findText, isMarkdownName, readPage } from "@conotes/core";
import type { Range } from "@conotes/core";
import type {
  RuntimeToServerMessage,
  ServerToRuntimeMessage,
  Writer,
} from "@conotes/protocol";
import { readTextOrNull, writeAtomically } from "../disk/files";
import { realTarget, targetRefusal, writableFile } from "../disk/realTarget";
import type { LivePage } from "../sync/livePage";
import { diskAuthor } from "../sync/pageFiles";
import { statePath } from "../workspace/workspaceFolder";
import {
  caretPeer,
  mayHaveWritten,
  mirrorWriteRole,
  turnAuthor,
  turnRoleAt,
  writeRefusal,
} from "./agentContext";
import type { AgentContext, PageRef, RunningTurn } from "./agentContext";
import type { MirrorOwner } from "../mirror/mirrorFeed";
import { sha256Of } from "../mirror/mirrorIndex";
import { now } from "../chats/chatBook";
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

function baseOf(message: Of<"file.changed">): string | null | undefined {
  if (message.baseSha256 !== undefined) return message.baseSha256;
  return typeof message.before === "string"
    ? sha256Of(message.before)
    : message.before;
}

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
    if (page === null) return;
    if (!turn.holds.has(page.pageId)) {
      const hold = this.context.pages.hold(page.pageId);
      turn.holds.set(page.pageId, hold);
      hold.catch(() => turn.holds.delete(page.pageId));
    }
    await turn.holds.get(page.pageId)?.catch(() => undefined);
  }

  async fileChanged(
    turns: readonly RunningTurn[],
    writer: RunningTurn | null,
    message: Of<"file.changed">,
    mirror: MirrorOwner | null,
  ): Promise<void> {
    if (writer !== null && message.by !== undefined) {
      await this.write(writer, message.by, message, mirror);
      return;
    }
    const refusal = this.refusalFor(turns, mirror, message.path);
    const only = turns.length === 1 ? turns[0] : undefined;
    if (only !== undefined && mayHaveWritten(only, message.path)) {
      await this.write(
        only,
        { chatId: only.chatId, turnId: only.turnId, editId: randomUUID() },
        message,
        mirror,
      );
    } else if (refusal !== undefined) {
      await this.undoWrite(mirror, message.path, message.before);
    } else {
      const page = this.page(message.path);
      if (page !== null) {
        await this.context.pages.takeIn(
          page.pageId,
          message,
          diskAuthor(runtimeUserId),
          mirror === null ? "folder" : "mirror",
        );
      } else if (mirror !== null) {
        await this.context.mirrors.takeIn(
          mirror,
          message.path,
          message.content,
          baseOf(message),
        );
      }
      await this.context.rescan();
    }
  }

  async mirrorRemoved(
    turns: readonly RunningTurn[],
    mirror: MirrorOwner,
    path: string,
  ): Promise<void> {
    if (this.refusalFor(turns, mirror, path) !== undefined) {
      await this.context.mirrors.resend(mirror, path);
      return;
    }
    await this.context.mirrors.remove(path);
  }

  async mirrorMoved(
    turns: readonly RunningTurn[],
    mirror: MirrorOwner,
    from: string,
    to: string,
  ): Promise<void> {
    if (
      this.refusalFor(turns, mirror, from) !== undefined ||
      this.refusalFor(turns, mirror, to) !== undefined
    ) {
      await this.context.mirrors.resend(mirror, from);
      await this.context.mirrors.resend(mirror, to);
      return;
    }
    await this.context.mirrors.move(from, to);
  }

  private refusalFor(
    turns: readonly RunningTurn[],
    mirror: MirrorOwner | null,
    path: string,
  ): string | undefined {
    const roles = turns.map((turn) => turnRoleAt(this.context, turn, path));
    if (mirror !== null) {
      roles.push(mirrorWriteRole(this.context, mirror, turns.length > 0, path));
    }
    return (
      roles
        .map((role) => writeRefusal(role, path))
        .find((reason) => reason !== null) ?? undefined
    );
  }

  async writeFile(
    turn: RunningTurn,
    editId: string,
    path: string,
    edit: (before: string | null) => string,
  ): Promise<void> {
    const { before, content } = await this.context.state.pause.during(
      async () => {
        const target = await writableFile(this.context.folder, path);
        const before = await readTextOrNull(target);
        const content = edit(before);
        await writeAtomically(
          statePath(this.context.folder, "tmp"),
          target,
          content,
          () => {
            this.context.wrote(path, content);
          },
        );
        return { before, content };
      },
    );
    this.changes.fileChanged(turn.turnId, editId, {
      path,
      before,
      after: content,
    });
    await this.context.rescan();
  }

  private async undoWrite(
    mirror: MirrorOwner | null,
    path: string,
    before: string | null | undefined,
  ): Promise<boolean> {
    if (mirror === null) return this.restore(path, before);
    await this.context.mirrors.resend(mirror, path);
    return true;
  }

  private async restore(
    path: string,
    before: string | null | undefined,
  ): Promise<boolean> {
    const page = this.page(path);
    if (page !== null && this.context.pages.liveDoc(page.pageId) !== null) {
      await this.context.pages.writeBack(page.pageId);
      return true;
    }
    const target = await realTarget(this.context.folder, path);
    if (target.kind === "state") {
      await this.context.state.changed(target.inside, true);
      return true;
    }
    if (target.kind === "outside" || before === undefined) return false;
    await this.context.state.pause.during(async () => {
      if (before === null) {
        await rm(target.absolute, { force: true });
        this.context.wrote(path, null);
        return;
      }
      await writeAtomically(
        statePath(this.context.folder, "tmp"),
        target.absolute,
        before,
        () => {
          this.context.wrote(path, before);
        },
      );
    });
    await this.context.rescan();
    return true;
  }

  private async refusal(
    turn: RunningTurn,
    mirror: MirrorOwner | null,
    path: string,
  ): Promise<string | null> {
    return (
      writeRefusal(turnRoleAt(this.context, turn, path), path) ??
      (mirror === null
        ? null
        : writeRefusal(
            mirrorWriteRole(this.context, mirror, true, path),
            path,
          )) ??
      targetRefusal(path, await realTarget(this.context.folder, path))
    );
  }

  private async write(
    turn: RunningTurn,
    by: Writer,
    message: Of<"file.changed">,
    mirror: MirrorOwner | null,
  ): Promise<void> {
    const editId = by.editId ?? randomUUID();
    if (turn.writingSteps.get(editId)?.kind === "edit") {
      turn.writingSteps.delete(editId);
    }
    const refusal = await this.refusal(turn, mirror, message.path);
    if (refusal !== null) {
      const reason = (await this.undoWrite(
        mirror,
        message.path,
        message.before,
      ))
        ? `${refusal}. The change was undone`
        : `${refusal}. The change could not be undone, so it is still in the file`;
      await this.context.chats.append(turn.chatId, {
        type: "edit.rejected",
        turnId: turn.turnId,
        at: now(),
        editId,
        path: message.path,
        reason,
      });
      this.answer(turn, message.path, by, { kind: "rejected", reason });
      return;
    }
    const page = this.page(message.path);
    let version: number | null = null;
    if (page !== null) {
      await this.hold(turn, message.path);
      const before = message.before;
      version = await this.context.pages.takeIn(
        page.pageId,
        message,
        turnAuthor(turn, editId),
        mirror === null ? "agent" : "mirror",
        (live) => {
          if (typeof before === "string" && before !== message.content) {
            this.tookInBefore(turn, editId, live, before);
          }
        },
      );
      turn.touched.add(page.pageId);
    } else {
      const written =
        mirror === null
          ? message.path
          : await this.context.mirrors.takeIn(
              mirror,
              message.path,
              message.content,
              baseOf(message),
            );
      this.changes.fileChanged(turn.turnId, editId, {
        path: written,
        before: written === message.path ? message.before : null,
        after: message.content,
      });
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
