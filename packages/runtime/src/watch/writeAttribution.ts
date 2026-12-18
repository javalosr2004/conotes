import type { Writer } from "@conotes/protocol";
import type { TextDiff } from "../turns/toolCalls";
import { hashText } from "./folderState";
import type { FileReport } from "./watchFolder";

type FileChanged = Extract<FileReport, { type: "file.changed" }>;

export interface WriteCandidate {
  by: Writer;
  diffs: readonly TextDiff[];
}

function occurrences(text: string, part: string): number {
  return text.split(part).length - 1;
}

function withoutEdit(text: string, diffs: readonly TextDiff[]): string | null {
  let reverted = text;
  let changed = false;
  for (const { oldText, newText } of diffs) {
    if (oldText === null || occurrences(reverted, newText) !== 1) continue;
    reverted = reverted.replace(newText, () => oldText);
    changed = true;
  }
  return changed ? reverted : null;
}

export function editLanded(
  diff: TextDiff,
  write: { content: string; before?: string | null | undefined },
): boolean {
  if (diff.newText !== "") return write.content.includes(diff.newText);
  if (diff.oldText === null || typeof write.before !== "string") return false;
  return (
    occurrences(write.before, diff.oldText) >
    occurrences(write.content, diff.oldText)
  );
}

function wholeToNewest(
  report: FileChanged,
  candidates: readonly WriteCandidate[],
): FileChanged[] {
  const { before } = report;
  const last = candidates.length - 1;
  return candidates.flatMap((candidate, index) => {
    if (index === last) return [{ ...report, by: candidate.by }];
    return typeof before !== "string"
      ? []
      : [{ ...report, content: before, by: candidate.by }];
  });
}

export function attributeWrite(
  report: FileChanged,
  candidates: readonly WriteCandidate[],
): FileChanged[] {
  const newest = candidates.at(-1);
  if (newest === undefined) return [report];
  const contents = [report.content];
  for (let index = candidates.length - 1; index > 0; index -= 1) {
    const later = contents[0] ?? "";
    const earlier = withoutEdit(later, candidates[index]?.diffs ?? []);
    if (earlier === null) return wholeToNewest(report, candidates);
    contents.unshift(earlier);
  }
  return candidates.map((candidate, index) => {
    const content = contents[index] ?? report.content;
    const before = contents[index - 1];
    if (index === 0 || before === undefined) {
      return { ...report, content, by: candidate.by };
    }
    return {
      ...report,
      content,
      before,
      baseSha256: hashText(before),
      by: candidate.by,
    };
  });
}
