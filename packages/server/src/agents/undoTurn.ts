import { canEditAs, mergeDoc } from "@conotes/core";
import type { ServerMessage } from "@conotes/protocol";
import type { Node } from "prosemirror-model";
import { now } from "../chats/chatBook";
import {
  putFile,
  readTarget,
  realTarget,
  writableFile,
} from "../disk/realTarget";
import type { Subscriber } from "../sync/livePages";
import { RequestError } from "../workspace/requestError";
import type { AgentContext } from "./agentContext";
import type { Changes } from "./turnChanges";
import { readTurnRecord } from "./turnHistory";

type Refusal = Extract<ServerMessage, { type: "undo.refused" }>;

export interface UndoRequest {
  chatId: string;
  turnId: string;
  editId: string | null;
  request: Refusal["request"];
}

function undoneDoc(before: Node, after: Node, current: Node): Node | null {
  const merged = mergeDoc(after, current, before);
  return merged.conflicts.length > 0 ? null : merged.doc;
}

export class TurnUndo {
  constructor(private readonly context: AgentContext) {}

  async undo(listener: Subscriber, request: UndoRequest): Promise<void> {
    const state = await this.context.chats.state(request.chatId);
    const turn = state?.turns.find((item) => item.turnId === request.turnId);
    if (state === null || turn === undefined) {
      throw new RequestError("not-found", "No such turn");
    }
    const { changes, text } = await readTurnRecord(
      this.context.state,
      request.turnId,
      request.editId,
    );
    const touched = [
      ...changes.pages.map(
        (page) => this.context.pathOf(page.pageId) ?? page.path,
      ),
      ...changes.files.map((file) => file.path),
      ...changes.tooLarge,
    ];
    if (state.owner !== listener.userId && touched.length === 0) {
      throw new RequestError("forbidden", "Only the chat's owner can undo it");
    }
    if (
      touched.some(
        (path) => !canEditAs(this.context.roleAt(listener.userId, path)),
      )
    ) {
      throw new RequestError(
        "forbidden",
        "You can only read some of the pages this would change",
      );
    }
    const refuse = (reason: Refusal["reason"], paths: string[] = []): void => {
      listener.send({
        v: 1,
        type: "undo.refused",
        chatId: request.chatId,
        turnId: request.turnId,
        editId: request.editId,
        request: request.request,
        reason,
        paths,
      });
    };
    if (turn.status === "queued" || turn.status === "running") {
      refuse("turn-running");
      return;
    }
    const edit = turn.parts.find(
      (part) => part.kind === "edit" && part.editId === request.editId,
    );
    if (
      turn.undone !== null ||
      (edit?.kind === "edit" &&
        (edit.status === "undone" || edit.status === "moved"))
    ) {
      refuse("already-undone");
      return;
    }
    const moved =
      request.request === "edit.moveToChat" && request.editId !== null
        ? (text ?? "")
        : null;
    if (this.context.teamEdits) {
      const result = await this.context.teamEdits.undo(this.context, request);
      if (result === null) {
        refuse("later-edits");
        return;
      }
      if (moved !== null) return this.moved(request, result);
    } else {
      const blocked = await this.revert(changes, listener.userId, moved === "");
      if (blocked) {
        refuse(blocked.reason, blocked.paths);
        return;
      }
      if (moved !== null) return this.moved(request, moved);
    }
    await this.context.chats.append(request.chatId, {
      type: "turn.undone",
      turnId: request.turnId,
      at: now(),
      editId: request.editId,
      undoneBy: listener.userId,
    });
  }

  private async moved(request: UndoRequest, text: string): Promise<void> {
    if (request.editId === null) return;
    await this.context.chats.append(request.chatId, {
      type: "edit.moved",
      turnId: request.turnId,
      at: now(),
      editId: request.editId,
      text,
    });
  }

  async revert(
    changes: Changes,
    userId: string,
    empty = false,
  ): Promise<{ reason: Refusal["reason"]; paths: string[] } | null> {
    const tangled = changes.pages.flatMap((page) =>
      page.tangled ? [page.path] : [],
    );
    if (tangled.length) return { reason: "later-edits", paths: tangled };
    if (changes.tooLarge.length)
      return { reason: "too-large", paths: changes.tooLarge };
    const blocked = empty ? null : await this.blockedPaths(changes);
    if (blocked === null) return { reason: "nothing-to-undo", paths: [] };
    if (blocked.length) return { reason: "later-edits", paths: blocked };
    await this.apply(changes, userId);
    return null;
  }

  private async blockedPaths(changes: Changes): Promise<string[] | null> {
    const blocked: string[] = [];
    let changed = false;
    for (const page of changes.pages) {
      const current = await this.context.pages.withPage(page.pageId, (live) =>
        Promise.resolve(live.doc),
      );
      const undone = undoneDoc(page.before, page.after, current);
      if (undone === null) blocked.push(page.path);
      else if (!undone.eq(current)) changed = true;
    }
    for (const file of changes.files) {
      const target = await realTarget(this.context.folder, file.path);
      if (target.kind !== "file") {
        blocked.push(file.path);
        continue;
      }
      const current = await readTarget(target);
      if (current === file.before) continue;
      if (current === file.after) changed = true;
      else blocked.push(file.path);
    }
    return blocked.length === 0 && !changed ? null : blocked;
  }

  private async apply(changes: Changes, userId: string): Promise<void> {
    for (const page of changes.pages) {
      await this.context.pages.applyAs(
        page.pageId,
        { clientId: "conotes", userId },
        (live) => undoneDoc(page.before, page.after, live.doc),
      );
      await this.context.pages.snapshotNow(page.pageId, userId, null);
    }
    for (const file of changes.files) {
      await this.context.state.pause.during(async () => {
        const target = await writableFile(this.context.folder, file.path);
        await putFile(target, file.before, () => {
          this.context.wrote(file.path, file.before);
        });
      });
    }
    if (changes.files.length > 0) await this.context.rescan();
  }
}
