import { dirname, join } from "node:path";
import {
  makeCheckedFolders,
  readCheckedEntry,
  replaceCheckedFileIfUnchanged,
} from "@conotes/disk";
import { storageLimit, storedValueSchema } from "@conotes/protocol";
import type { ClientMessage } from "@conotes/protocol";
import { scratchOf, writableFile } from "../disk/realTarget";
import type { FileTarget } from "../disk/realTarget";
import { declaredData, storagePath } from "../pages/appData";
import type { OperationsContext } from "../pages/pageOperations";
import { RequestError } from "./requestError";
import type { Listener } from "./tabs";

type Request = Extract<ClientMessage, { type: "storage.request" }>;

function invalid(): never {
  throw new RequestError(
    "bad-message",
    "Fix the app’s data file first. It must contain a valid JSON object.",
  );
}

function tooLarge(): never {
  throw new RequestError("too-large", "The app’s data file must fit in 1 MB.");
}

function checkKey(key: string): void {
  if (key.length > 200)
    throw new RequestError(
      "bad-message",
      "Storage keys can have at most 200 characters.",
    );
}

function parse(text: string) {
  try {
    return storedValueSchema.parse(JSON.parse(text));
  } catch {
    return invalid();
  }
}

async function direct(root: string, path: string) {
  const target = await writableFile(root, path);
  if (
    target.absolute !== join(target.root, path) ||
    path.split("/").some((part) => part.startsWith("."))
  ) {
    throw new RequestError(
      "forbidden",
      "App storage needs a regular workspace file.",
    );
  }
  return target;
}

async function readData(absolute: string) {
  const entry = await readCheckedEntry(absolute, storageLimit).catch(
    (error: unknown) => {
      if (error instanceof Error && "code" in error && error.code === "ENOENT")
        return undefined;
      throw error;
    },
  );
  if (entry === undefined) return null;
  if (entry?.kind !== "file") return invalid();
  if (entry.bytes === null || entry.bytes.length > storageLimit)
    return tooLarge();
  if (!entry.bytes.equals(Buffer.from(entry.bytes.toString())))
    return invalid();
  return entry.bytes;
}

export async function answerStorage(
  context: OperationsContext,
  listener: Listener,
  message: Request,
): Promise<void> {
  const { path, operation, id } = message;
  context.access.check(listener.userId, message);
  const app = await direct(context.root, path);
  const data = storagePath(path, await declaredData(app.absolute));
  const check = () => {
    context.access.check(listener.userId, { ...message, path: data });
    context.access.check(listener.userId, message);
  };
  check();

  const target = await direct(context.root, data);
  const outcome = await fileStorage(
    target,
    operation,
    check,
    async () => {
      if ((await readCheckedEntry(app.absolute, 0))?.kind !== "file")
        throw new RequestError("not-found", "This app is no longer available.");
    },
    dirname(data) !== dirname(path),
  );
  if (operation.op !== "read") {
    context.wrote(data, outcome.file);
    await context.rescan();
  }
  check();
  listener.send({
    v: 1,
    type: "storage.result",
    id,
    dataPath: data,
    result: { json: outcome.json },
  });
}

export interface StorageOutcome {
  file: string;
  json: string;
}

export function applyStorage(
  source: string,
  operation: Request["operation"],
): StorageOutcome {
  const object = parse(source);
  if (!object || typeof object !== "object" || Array.isArray(object))
    return invalid();
  const values = new Map(Object.entries(object));
  for (const key of values.keys()) checkKey(key);
  if (operation.op !== "read") {
    checkKey(operation.key);
    if (operation.op === "delete") values.delete(operation.key);
    else values.set(operation.key, parse(operation.json));
    const sorted = Object.fromEntries(
      [...values.keys()].sort().map((key) => [key, values.get(key)]),
    );
    const file = JSON.stringify(sorted, null, 2) + "\n";
    if (Buffer.byteLength(file) > storageLimit) return tooLarge();
    return { file, json: JSON.stringify(Object.fromEntries(values)) };
  }
  const json = JSON.stringify(Object.fromEntries(values));
  return { file: source, json };
}

export async function fileStorage(
  target: FileTarget,
  operation: Request["operation"],
  check: () => void,
  verify?: () => Promise<void>,
  folders = true,
): Promise<StorageOutcome> {
  for (let attempt = 0; attempt < 8; attempt++) {
    await verify?.();
    const before = await readData(target.absolute);
    const source = before?.toString() ?? "{}";
    const outcome = applyStorage(source, operation);
    if (operation.op !== "read") {
      if (before === null && folders) {
        check();
        await makeCheckedFolders(target.root, dirname(target.absolute));
      }
      const saved = await replaceCheckedFileIfUnchanged(
        scratchOf(target),
        target.absolute,
        outcome.file,
        (bytes) =>
          bytes === null ? before === null : before?.equals(bytes) === true,
        check,
      );
      if (!saved) continue;
    }
    return outcome;
  }
  throw new RequestError(
    "server-error",
    "The data file keeps changing. Try saving again.",
  );
}
