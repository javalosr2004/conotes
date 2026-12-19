import type {
  RuntimeToServerMessage,
  ServerToRuntimeMessage,
} from "@conotes/protocol";
import { isStatePath } from "./statePath";

export function mirrorUpdate(
  message: ServerToRuntimeMessage,
): ServerToRuntimeMessage | null {
  if (message.type === "pageEdit.result") return message;
  if (message.type === "mirror.caughtUp" && message.mirror === undefined) {
    return {
      ...message,
      paths: message.paths.filter((path) => !isStatePath(path)),
    };
  }
  if (
    (message.type === "file.update" || message.type === "file.listed") &&
    message.mirror === undefined &&
    !isStatePath(message.path)
  )
    return message;
  return null;
}

export function mirrorReport(message: RuntimeToServerMessage): boolean {
  if (message.type === "runtime.hello" || message.type === "runtime.status")
    return !message.status.shared && message.status.agents.length === 0;
  if (message.type === "pageEdit.send")
    return !("path" in message.edit && isStatePath(message.edit.path));
  if (message.type === "mirror.since") return message.mirror === undefined;
  if (
    message.type === "file.changed" ||
    message.type === "file.removed" ||
    message.type === "file.moved"
  ) {
    return (
      message.by === undefined &&
      message.mirror === undefined &&
      (message.type === "file.moved"
        ? !isStatePath(message.from) && !isStatePath(message.to)
        : !isStatePath(message.path))
    );
  }
  return false;
}
