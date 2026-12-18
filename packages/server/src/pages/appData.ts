import { posix } from "node:path";
import { readCheckedEntry } from "@conotes/disk";
import { appDataPath, workspacePathSchema } from "@conotes/protocol";
import { RequestError } from "../workspace/requestError";

function attribute(tag: string, name: string): string | undefined {
  const value = new RegExp(
    `\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`,
    "i",
  ).exec(tag);
  return value?.[1] ?? value?.[2] ?? value?.[3];
}

export async function declaredData(absolute: string): Promise<string | null> {
  const entry = await readCheckedEntry(absolute, Infinity);
  if (entry?.kind !== "file" || !entry.bytes)
    throw new RequestError("not-found", "This app is no longer available.");
  const html = entry.bytes.toString().replace(/<!--[\s\S]*?-->/g, "");
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (attribute(tag, "name") === "conotes-data")
      return attribute(tag, "content") ?? "";
  }
  return null;
}

export function storagePath(app: string, name: string | null): string {
  if (name === null) return appDataPath(app);
  const path = posix.join(posix.dirname(app), name);
  if (
    !name.endsWith(".data.json") ||
    name.startsWith("/") ||
    /^[a-z][a-z0-9+.-]*:/i.test(name) ||
    name
      .split("/")
      .some((part) => part.startsWith(".") && part !== "." && part !== "..") ||
    !workspacePathSchema.safeParse(path).success
  )
    throw new RequestError(
      "bad-message",
      "Name a visible .data.json file inside this workspace.",
    );
  return path;
}
