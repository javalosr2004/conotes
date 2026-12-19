import { randomUUID } from "node:crypto";
import { isArtifactPath, mirrorReport } from "@conotes/core";
import type {
  RuntimeToServerMessage,
  ServerToRuntimeMessage,
} from "@conotes/protocol";
import { pageEditReceiptSchema as receipt } from "@conotes/protocol";
import { now } from "../chats/chatBook";
import { startEdit } from "./agentWrites";
import { mayHaveWritten } from "./agentContext";
import type { AgentContext, RunningTurn } from "./agentContext";
import type { UndoRequest } from "./undoTurn";

type Report<T extends RuntimeToServerMessage["type"]> = Extract<
  RuntimeToServerMessage,
  { type: T }
>;
type Edit = Report<"pageEdit.send">["edit"];
type Answer = Extract<ServerToRuntimeMessage, { type: "pageEdit.result" }>;

const reason = "The team workspace could not accept this edit";
interface Part {
  part: string;
  path: string;
  text: string;
}
interface Session {
  label: string;
  parts: Map<string, Part>;
  opened: boolean;
}

function record(turnId: string): string {
  return `history/local/${turnId}.json`;
}

export class TeamEdits {
  private readonly sessions = new Map<string, Session>();
  private readonly pending = new Map<string, (result: Answer | null) => void>();
  constructor(
    readonly send: (message: RuntimeToServerMessage) => void,
    private readonly online: () => boolean,
  ) {}

  receive(result: Answer): void {
    this.pending.get(result.token)?.(result);
  }
  disconnect(): void {
    for (const done of this.pending.values()) done(null);
    for (const session of this.sessions.values()) session.opened = false;
  }

  private request(label: string, edit: Edit): Promise<boolean> {
    const token = randomUUID();
    const message = {
      v: 1 as const,
      type: "pageEdit.send" as const,
      label,
      token,
      edit,
    };
    if (!this.online() || !mirrorReport(message)) return Promise.resolve(false);
    const opening = edit.kind === "open" || edit.kind === "start";
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.pending.get(token)?.(null), 30000);
      this.pending.set(token, (result) => {
        if (
          result &&
          (result.label !== label ||
            opening !==
              (result.outcome === "opened" || result.outcome === "refused"))
        )
          return;
        clearTimeout(timer);
        this.pending.delete(token);
        resolve(result?.outcome === "opened" || result?.outcome === "applied");
      });
      this.send(message);
    });
  }

  private async session(turn: RunningTurn): Promise<Session> {
    const current = this.sessions.get(turn.turnId);
    if (current) return current;
    const session: Session = {
      label: randomUUID(),
      parts: new Map(),
      opened: false,
    };
    this.sessions.set(turn.turnId, session);
    session.opened = await this.request(session.label, {
      kind: "open",
      name: turn.agentName,
    });
    return session;
  }

  private part(session: Session, editId: string, path: string): Part {
    const part = session.parts.get(editId) ?? {
      part: randomUUID(),
      path,
      text: "",
    };
    session.parts.set(editId, part);
    return part;
  }

  async edit(
    context: AgentContext,
    turn: RunningTurn,
    message: Report<
      | "edit.target"
      | "edit.start"
      | "edit.draft"
      | "edit.chunk"
      | "edit.end"
      | "edit.dropped"
    >,
  ): Promise<void> {
    const { editId, chatId, turnId } = message;
    const session = await this.session(turn);
    const info =
      "path" in message
        ? this.part(session, editId, message.path)
        : session.parts.get(editId);
    if (!info) return;
    const { path, part } = info;
    const address = { v: 1 as const, chatId, turnId, editId };
    const notify = (edit: Edit): void => {
      if (session.opened)
        this.send({
          v: 1,
          type: "pageEdit.send",
          label: session.label,
          token: randomUUID(),
          edit,
        });
    };
    switch (message.type) {
      case "edit.target":
      case "edit.draft":
        await startEdit(
          context,
          turn,
          editId,
          path,
          "tool",
          message.type === "edit.target" ? message.stepId : editId,
        );
        notify({
          kind: message.type === "edit.target" ? "target" : "draft",
          part,
          path,
          find: message.find,
        });
        return;
      case "edit.start": {
        const ok =
          session.opened &&
          (await this.request(session.label, {
            kind: "start",
            part,
            path,
            find: message.find,
            mode: message.mode,
          }));
        if (ok) await startEdit(context, turn, editId, path, "stream", null);
        context.runtimes.send(
          turn.runtimeId,
          ok
            ? { ...address, type: "edit.opened" }
            : { ...address, type: "edit.refused", error: reason },
        );
        return;
      }
      case "edit.chunk":
        info.text += message.delta;
        notify({ kind: "chunk", part, delta: message.delta });
        await context.chats.live(chatId, {
          type: isArtifactPath(path) ? "artifact.writing" : "edit.writing",
          turnId,
          at: now(),
          editId,
          path,
          delta: message.delta,
        });
        return;
      case "edit.dropped":
        notify({ kind: "drop", part });
        return;
      case "edit.end": {
        const ok =
          session.opened &&
          (await this.request(session.label, { kind: "end", part }));
        if (info.text.trim() === "") {
          await context.chats.append(chatId, {
            type: "edit.empty",
            turnId,
            at: now(),
            editId,
            path,
          });
          return;
        }
        await this.result(context, turn, path, editId, editId, ok);
      }
    }
  }

  async file(
    context: AgentContext,
    turns: RunningTurn[],
    own: RunningTurn | null,
    message: Report<"file.changed">,
  ): Promise<void> {
    const { path, content, before, baseVersion, baseSha256 } = message;
    const only = turns.length === 1 ? turns[0] : undefined;
    const turn = own ?? (only && mayHaveWritten(only, path) ? only : null);
    if (!turn) {
      if (message.by === undefined) this.send(message);
      return;
    }
    const session = await this.session(turn);
    const original = message.by?.editId ?? null;
    if (original !== null && turn.writingSteps.get(original)?.kind === "edit")
      turn.writingSteps.delete(original);
    const editId = original ?? randomUUID();
    const { part } = this.part(session, editId, path);
    await startEdit(context, turn, editId, path, "tool", original);
    const ok =
      session.opened &&
      (await this.request(session.label, {
        kind: "write",
        part,
        path,
        content,
        before,
        baseVersion,
        baseSha256,
      }));
    await this.result(context, turn, path, editId, original, ok);
  }

  private async result(
    context: AgentContext,
    turn: RunningTurn,
    path: string,
    editId: string,
    original: string | null,
    ok: boolean,
  ): Promise<void> {
    const { chatId, turnId } = turn;
    const fields = { turnId, editId, path, at: now() };
    await context.chats.append(
      chatId,
      ok
        ? { ...fields, type: "edit.applied", version: null }
        : { ...fields, type: "edit.rejected", reason },
    );
    context.runtimes.send(turn.runtimeId, {
      v: 1,
      type: "file.result",
      path,
      by: { turnId, chatId, editId: original },
      result: ok
        ? { kind: "applied", version: null }
        : { kind: "rejected", reason },
    });
  }

  async close(context: AgentContext, turn: RunningTurn): Promise<void> {
    const session = this.sessions.get(turn.turnId);
    if (!session) return;
    this.sessions.delete(turn.turnId);
    const { label, parts } = session;
    if (session.opened) await this.request(label, { kind: "close" });
    await context.state.write(
      record(turn.turnId),
      JSON.stringify({
        label,
        parts: [...parts].map(([id, p]) => [id, p.part, p.text]),
      }),
    );
  }

  async undo(
    context: AgentContext,
    request: UndoRequest,
  ): Promise<string | null> {
    const data = await context.state.read(record(request.turnId));
    if (data === null) return null;
    const { label, parts } = receipt.parse(JSON.parse(data));
    const part = parts.find(([id]) => id === request.editId);
    if (request.editId !== null && !part) return null;
    const text = part?.[2] ?? "";
    if (request.request === "edit.moveToChat" && !text) return null;
    return (await this.request(label, {
      kind: "undo",
      part: part?.[1] ?? null,
    }))
      ? text
      : null;
  }
}
