import { TeamThreads } from "./teamThreads";
import { randomUUID } from "node:crypto";
import { isArtifactPath, mirrorReport } from "@conotes/core";
import type {
  PageToolName,
  RuntimeToServerMessage,
  ServerToRuntimeMessage,
} from "@conotes/protocol";
import { pageEditReceiptSchema as receipt } from "@conotes/protocol";
import { now } from "../chats/chatBook";
import { startEdit } from "./agentWrites";
import { mayHaveWritten } from "./agentContext";
import type { AgentContext, RunningTurn } from "./agentContext";
import type { ServerToolResult } from "./serverTools";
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
  stream?: Extract<Edit, { kind: "start" }>;
}
interface Session {
  label: string;
  parts: Map<string, Part>;
  opened: boolean;
}

function record(turnId: string): string {
  return `history/local/${turnId}.json`;
}

export class TeamEdits extends TeamThreads {
  private readonly sessions = new Map<string, Session>();
  private readonly pending = new Map<string, (result: Answer | null) => void>();
  constructor(
    readonly send: (message: RuntimeToServerMessage) => void,
    private readonly online: () => boolean,
  ) {
    super();
  }

  private readonly waiting = new Set<() => void>();
  private ended = false;
  connected(): void {
    for (const resume of this.waiting) resume();
    this.waiting.clear();
  }
  stop(): void {
    this.ended = true;
    this.disconnect();
    this.connected();
  }
  async forward(message: Report<"file.removed" | "file.moved">): Promise<void> {
    await this.ready();
    const file = { ...message };
    delete file.by;
    if (!this.ended && mirrorReport(file)) this.send(file);
  }
  private async ready(): Promise<void> {
    if (!this.online() && !this.ended)
      await new Promise<void>((resolve) => this.waiting.add(resolve));
  }
  receive(result: Answer): void {
    this.pending.get(result.token)?.(result);
  }
  disconnect(): void {
    for (const done of this.pending.values()) done(null);
    for (const session of this.sessions.values()) session.opened = false;
  }

  private async request(
    label: string,
    edit: Edit,
    turn?: RunningTurn,
    text?: string,
    before?: string | null,
  ): Promise<boolean> {
    const token = randomUUID();
    let result: Answer | null;
    do {
      await this.ready();
      if (this.ended) return false;
      if (turn && !(await this.session(turn)).opened) return false;
      result = await this.exchange(label, edit, token);
    } while (!result && !this.online());

    if (
      result?.outcome === "applied" &&
      turn &&
      text &&
      before !== undefined &&
      result.marks
    )
      await this.handoffs(turn, text, before, result.marks).catch(
        (error: unknown) => {
          console.error("Could not hand off the edit", error);
        },
      );
    return result?.outcome === "opened" || result?.outcome === "applied";
  }

  protected exchange(
    label: string,
    edit: Edit,
    token = randomUUID(),
  ): Promise<Answer | null> {
    const message = {
      v: 1 as const,
      type: "pageEdit.send" as const,
      label,
      token,
      edit,
    };
    if (!this.online() || !mirrorReport(message)) return Promise.resolve(null);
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
        resolve(result);
      });
      this.send(message);
    });
  }

  protected async labelFor(turn: RunningTurn): Promise<string | null> {
    const session = await this.session(turn);
    return session.opened ? session.label : null;
  }

  private async session(turn: RunningTurn): Promise<Session> {
    const current = this.sessions.get(turn.turnId);
    if (current?.opened) return current;
    const session: Session = current ?? {
      label: randomUUID(),
      parts: new Map(),
      opened: false,
    };
    this.sessions.set(turn.turnId, session);
    session.opened = await this.request(session.label, {
      kind: "open",
      name: turn.agentName,
      agent: turn.agent.agent,
    });
    if (session.opened)
      for (const info of session.parts.values()) {
        if (!info.stream) continue;
        const opened = await this.exchange(session.label, info.stream);
        if (opened?.outcome === "opened" && info.text)
          this.send({
            v: 1,
            type: "pageEdit.send",
            label: session.label,
            token: randomUUID(),
            edit: { kind: "chunk", part: info.part, delta: info.text },
          });
      }
    return session;
  }

  async tool(
    turn: RunningTurn,
    name: PageToolName,
    input: Record<string, unknown>,
  ): Promise<ServerToolResult> {
    const label = await this.labelFor(turn);
    const result =
      label === null
        ? null
        : await this.exchange(label, { kind: "tool", name, input });
    return (
      result?.reply ?? {
        text: "The team server did not answer. Check the pages before you try again. If it keeps happening, the server may need a CoNotes update.",
        isError: true,
      }
    );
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
        const stream: Extract<Edit, { kind: "start" }> = {
          kind: "start",
          part,
          path,
          find: message.find,
          mode: message.mode,
        };
        const ok =
          session.opened && (await this.request(session.label, stream, turn));
        if (ok) info.stream = stream;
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
          (await this.request(
            session.label,
            { kind: "end", part },
            turn,
            info.text,
            null,
          ));
        delete info.stream;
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
      await this.ready();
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
      (await this.request(
        session.label,
        {
          kind: "write",
          part,
          path,
          content,
          before,
          baseVersion,
          baseSha256,
        },
        turn,
        content,
        before,
      ));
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
