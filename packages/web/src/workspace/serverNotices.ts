import type { ServerMessage } from "@conotes/protocol";
import type { Notice } from "./workspaceUi";

type ErrorMessage = Extract<ServerMessage, { type: "error" }>;
type GoneMessage = Extract<ServerMessage, { type: "page.gone" }>;

const attempts: Record<string, string> = {
  "page.create": "create the page",
  "page.rename": "rename the page",
  "page.setIcon": "change the page icon",
  "page.move": "move the page",
  "page.trash": "move that to the trash",
  "trash.list": "show the trash",
  "trash.restore": "restore from the trash",
  "favorite.set": "change your favorites",
  "search.query": "search",
  "history.list": "show the page history",
  "history.read": "show that version",
  "history.restore": "restore that version",
  "page.subscribe": "open the page",
  "page.steps": "save your latest edit",
  "chat.create": "start the chat",
  "chat.open": "open the chat",
  "chat.send": "send your message",
  "chat.cancel": "stop the agent",
  "chat.rename": "rename the chat",
  "chat.delete": "delete the chat",
  "chat.setAgent": "change the chat's agent",
  "chat.undo": "undo the agent's changes",
  "edit.moveToChat": "move the text to the chat",
  "permission.answer": "answer the agent",
  "question.answer": "answer the agent",
  "comment.create": "add the comment",
  "comment.reply": "reply",
  "thread.resolve": "change the thread",
  "mention.send": "send the mention",
  "runtime.configure": "change that computer's settings",
  "runtime.forget": "remove that computer",
  "job.pause": "change the job",
  "job.webhook": "change the job's webhook",
  "job.runNow": "start the job",
  "job.delete": "delete the job",
};

const shownInForm = new Set(["job.create", "job.edit"]);

const nextSteps: Record<ErrorMessage["code"], string> = {
  "bad-message": "Reload the app and try again.",
  forbidden: "You do not have permission to do that here.",
  "not-found": "It may have been moved or deleted. Check the sidebar.",
  "not-subscribed": "Reload the page to keep editing.",
  "too-large": "Make it smaller and try again.",
  "unsupported-version": "Reload the app to get the latest version.",
  "server-error": "Try again. If it keeps failing, check the server's log.",
};

export function errorNotice(message: ErrorMessage): Omit<Notice, "id"> | null {
  if (message.code === "not-subscribed") return null;
  if (shownInForm.has(message.request ?? "")) return null;
  const attempt =
    message.request === undefined ? undefined : attempts[message.request];
  return {
    title: `Could not ${attempt ?? "finish that"}`,
    detail: `${message.message}. ${nextSteps[message.code]}`,
  };
}

export function goneNotice(message: GoneMessage): Omit<Notice, "id"> {
  const name = `“${message.title}”`;
  if (message.reason === "unshared") {
    return {
      title: `${name} is no longer shared with you`,
      detail: "Ask whoever shared it if you still need it.",
    };
  }
  if (message.reason === "trashed") {
    return {
      title: `${name} is in the trash`,
      detail: "Restore it from Trash in the sidebar if you need it back.",
    };
  }
  return {
    title: `${name} was deleted outside CoNotes`,
    detail: message.keptInTrash
      ? "Edits that were not saved yet are kept in Trash in the sidebar."
      : "Everything written here had already been saved to the file.",
  };
}
