import { mentionsInText } from "@conotes/core";
import { serverMessageSchema } from "@conotes/protocol";
import type { ClientMessage, ServerMessage } from "@conotes/protocol";
import { WebSocket } from "ws";
import { RequestError } from "../workspace/requestError";

export const chatsHeader = "x-conotes-chats";

const pages = new Set<string>([
  "workspace.join",
  "page.subscribe",
  "page.unsubscribe",
  "page.steps",
  "presence.update",
  "page.create",
  "page.fromTemplate",
  "page.saveAsTemplate",
  "page.rename",
  "page.setIcon",
  "page.move",
  "page.trash",
  "trash.list",
  "favorite.set",
  "trash.restore",
  "search.query",
  "history.list",
  "history.read",
  "history.restore",
  "storage.request",
  "seen.mark",
  "comment.create",
  "comment.reply",
  "thread.resolve",
]);
const local = new Set<string>([
  "mention.send",
  "chat.create",
  "chat.open",
  "chat.close",
  "chat.send",
  "chat.cancel",
  "chat.rename",
  "chat.delete",
  "chat.setAgent",
  "chat.undo",
  "edit.moveToChat",
  "permission.answer",
  "question.answer",
  "runtime.configure",
  "agent.signIn",
  "agent.signInSecret",
  "agent.signInCancel",
  "places.show",
  "seen.mark",
  "job.create",
  "job.edit",
  "job.pause",
  "job.webhook",
  "job.runNow",
  "job.delete",
]);
const replies = new Set<string>([
  "storage.result",
  "inbox.changed",
  "workspace.joined",
  "tree.changed",
  "presence.changed",
  "preview.started",
  "preview.text",
  "preview.ended",
  "page.snapshot",
  "page.steps",
  "history.added",
  "history.listed",
  "history.version",
  "page.conflicts",
  "favorites.changed",
  "trash.listed",
  "search.results",
  "page.gone",
  "page.links",
  "threads.listed",
  "thread.changed",
  "myAccess.changed",
  "people.listed",
]);
export const localReplies = new Set<string>([
  "chats.listed",
  "chat.changed",
  "chat.removed",
  "chat.opened",
  "chat.event",
  "undo.refused",
  "runtimes.listed",
  "runtime.changed",
  "places.shown",
  "jobs.listed",
  "job.changed",
  "job.removed",
  "inbox.changed",
  "error",
]);

const chatReplies = new Set<string>(
  [...localReplies].filter((type) => type !== "error"),
);

export function chatReply(message: ServerMessage): boolean {
  return message.type === "error" || chatReplies.has(message.type);
}

export function pageReply(message: ServerMessage): boolean {
  return message.type === "error"
    ? message.request === undefined || pages.has(message.request)
    : replies.has(message.type);
}

export function pageRequest(
  message: ClientMessage,
  allowLocal: boolean,
): boolean {
  if (message.type === "seen.mark" && message.target.kind === "chat") {
    if (allowLocal) return false;
    throw new RequestError("forbidden", "Chats are private");
  }
  if (
    (message.type === "comment.create" || message.type === "comment.reply") &&
    (message.toAgent !== null ||
      mentionsInText(message.body).some((m) => m.target.kind === "agent"))
  ) {
    if (allowLocal) return false;
    throw new RequestError(
      "forbidden",
      "Send directed comments through the local app",
    );
  }
  if (pages.has(message.type)) return true;
  if (allowLocal && local.has(message.type)) return false;
  throw new RequestError(
    "forbidden",
    "This request is unavailable on a team page connection",
  );
}

export interface PageServer {
  server: string;
  token: string;
  signal: AbortSignal;
  chats: boolean;
}

export function openPages(
  target: PageServer,
  join: Extract<ClientMessage, { type: "workspace.join" }>,
  send: (message: ServerMessage) => void,
  close: () => void,
): {
  ready: Promise<void>;
  write: (message: ClientMessage) => void;
  leave: () => void;
} {
  const socket = new WebSocket(new URL("/socket", target.server), {
    headers: {
      Authorization: `Bearer ${target.token}`,
      ...(target.chats ? { [chatsHeader]: "1" } : {}),
    },
    handshakeTimeout: 10000,
    maxPayload: 8 * 1024 * 1024,
  });
  const stop = (): void => {
    socket.terminate();
  };
  target.signal.addEventListener("abort", stop, { once: true });
  let left = false;
  const write = (message: ClientMessage): void => {
    if (socket.readyState === WebSocket.OPEN)
      socket.send(JSON.stringify(message));
  };
  const ready = new Promise<void>((resolve, reject) => {
    socket.on("open", () => {
      write(join);
    });
    socket.on("message", (data) => {
      if (left || !Buffer.isBuffer(data)) return;
      try {
        const parsed = serverMessageSchema.safeParse(
          JSON.parse(data.toString()),
        );
        if (!parsed.success) return;
        if (
          !pageReply(parsed.data) &&
          !(target.chats && chatReply(parsed.data))
        )
          return;
        const message = parsed.data;
        if (message.type === "workspace.joined") {
          if (message.workspaceId !== join.workspaceId) {
            socket.terminate();
            return;
          }
          if (!target.chats) resolve();
        }
        send(message);
        if (message.type === "chats.listed") resolve();
        if (message.type === "error" && message.request === "workspace.join")
          socket.close();
      } catch {
        socket.terminate();
      }
    });
    socket.on("error", () => {
      socket.terminate();
    });
    socket.on("close", () => {
      target.signal.removeEventListener("abort", stop);
      reject(
        new RequestError("forbidden", "Could not join the team workspace"),
      );
      if (!left) close();
    });
  });
  return {
    ready,
    write,
    leave: () => {
      left = true;
      socket.close();
    },
  };
}
