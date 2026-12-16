import type { Writer } from "@conotes/protocol";
import type { TextDiff } from "../turns/toolCalls";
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
    if (earlier === null) return [{ ...report, by: newest.by }];
    contents.unshift(earlier);
  }
  return candidates.map((candidate, index) => {
    const before = index === 0 ? report.before : contents[index - 1];
    return {
      ...report,
      content: contents[index] ?? report.content,
      ...(before === undefined ? {} : { before }),
      by: candidate.by,
    };
  });
}
