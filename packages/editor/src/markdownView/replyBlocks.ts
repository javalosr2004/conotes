export interface BlockSplit {
  readonly text: string;
  readonly done: readonly string[];
  readonly lastStart: number;
}

export const noBlocks: BlockSplit = { text: "", done: [], lastStart: 0 };

interface Fence {
  readonly marker: string;
}

const fenceOpen = /^ {0,3}(`{3,}|~{3,})/;

function fenceAt(line: string, open: Fence | null): Fence | null | "close" {
  const match = fenceOpen.exec(line);
  if (match === null) return open;
  const marker = match[1] ?? "";
  if (open === null) return { marker };
  const closes =
    marker.startsWith(open.marker.charAt(0)) &&
    marker.length >= open.marker.length &&
    line.trim() === marker;
  return closes ? "close" : open;
}

function startsBlock(line: string): boolean {
  return line.trim() !== "" && !/^[ \t]/.test(line);
}

export function splitReply(text: string, previous: BlockSplit): BlockSplit {
  const from = text.startsWith(previous.text) ? previous : noBlocks;
  const done = [...from.done];
  let start = from.lastStart;
  let fence: Fence | null = null;
  let blank = false;
  let at = start;
  while (at < text.length) {
    const newline = text.indexOf("\n", at);
    const end = newline === -1 ? text.length : newline;
    const line = text.slice(at, end);
    if (fence === null && blank && startsBlock(line) && at > start) {
      done.push(text.slice(start, at).replace(/\s+$/, ""));
      start = at;
    }
    const next = fenceAt(line, fence);
    fence = next === "close" ? null : next;
    blank = fence === null && line.trim() === "";
    if (newline === -1) break;
    at = newline + 1;
  }
  return { text, done, lastStart: start };
}

export function lastBlock(split: BlockSplit): string {
  return split.text.slice(split.lastStart);
}

function openFence(block: string): string | null {
  let fence: Fence | null = null;
  for (const line of block.split("\n")) {
    const next = fenceAt(line, fence);
    fence = next === "close" ? null : next;
  }
  return fence?.marker ?? null;
}

function count(text: string, pattern: RegExp): number {
  return text.match(pattern)?.length ?? 0;
}

function closeInline(block: string): string {
  const trimmed = block.replace(/(^|\s)[*_~`[]+$/, "$1");
  if (count(trimmed, /`/g) % 2 === 1) return `${trimmed}\``;
  const plain = trimmed.replace(/`[^`]*`/g, "");
  const link = /\]\([^)\s]*$/.test(plain) ? ")" : "";
  const strike = count(plain, /~~/g) % 2 === 1 ? "~~" : "";
  const strong = count(plain, /\*\*/g) % 2 === 1 ? "**" : "";
  const rest = plain.replace(/\*\*/g, "").replace(/^\s*\* /gm, "");
  const em = count(rest, /\*/g) % 2 === 1 ? "*" : "";
  return trimmed + link + em + strong + strike;
}

export function closeOpenSyntax(block: string): string {
  const fence = openFence(block);
  if (fence !== null) return `${block.replace(/\n?$/, "\n")}${fence}`;
  return closeInline(block);
}
