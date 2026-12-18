import { isMarkdownName } from "@conotes/core";
import type { KnownFile } from "./folderState";

export const heldTextLimit = 1024 * 1024;
export const heldTextBudget = 64 * 1024 * 1024;

export interface BeforeField {
  before?: string | null;
  baseSha256?: string | null;
}

const sha256Hex = /^[0-9a-f]{64}$/;

export function beforeOf(file: KnownFile | undefined): BeforeField {
  if (file === undefined) return { before: null, baseSha256: null };
  return {
    ...(file.text === null ? {} : { before: file.text }),
    ...(sha256Hex.test(file.hash) ? { baseSha256: file.hash } : {}),
  };
}

export function respelledPath(
  path: string,
  from: string,
  to: string,
): string | null {
  return path === from || path.startsWith(`${from}/`)
    ? to + path.slice(from.length)
    : null;
}

export class KnownFiles {
  private readonly files = new Map<string, KnownFile>();
  private readonly held = new Map<string, number>();
  private heldLength = 0;

  get(path: string): KnownFile | undefined {
    return this.files.get(path);
  }

  has(path: string): boolean {
    return this.files.has(path);
  }

  paths(): IterableIterator<string> {
    return this.files.keys();
  }

  entries(): IterableIterator<[string, KnownFile]> {
    return this.files.entries();
  }

  set(path: string, file: KnownFile): void {
    this.release(path);
    const length = file.text?.length ?? 0;
    if (file.text === null || isMarkdownName(path)) {
      this.files.set(path, file);
    } else if (length > heldTextLimit) {
      this.files.set(path, { ...file, text: null });
    } else {
      this.files.set(path, file);
      this.held.set(path, length);
      this.heldLength += length;
      this.evict();
    }
  }

  delete(path: string): void {
    this.release(path);
    this.files.delete(path);
  }

  respell(from: string, to: string): void {
    for (const [path, file] of [...this.files]) {
      const now = respelledPath(path, from, to);
      if (now === null) continue;
      this.delete(path);
      this.set(now, file);
    }
  }

  private release(path: string): void {
    const length = this.held.get(path);
    if (length === undefined) return;
    this.held.delete(path);
    this.heldLength -= length;
  }

  private evict(): void {
    for (const path of this.held.keys()) {
      if (this.heldLength <= heldTextBudget) return;
      this.release(path);
      const file = this.files.get(path);
      if (file !== undefined) this.files.set(path, { ...file, text: null });
    }
  }
}
