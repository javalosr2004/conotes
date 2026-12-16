import { join } from "node:path";

export function newRunFolder(kind: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return join(import.meta.dirname, "..", "..", ".verify", `${stamp}-${kind}`);
}

export function fileSlug(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return slug === "" ? "root" : slug;
}
