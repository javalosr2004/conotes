import { attributeWrite } from "../watch/writeAttribution";
import type { FileReport } from "../watch/watchFolder";
import type { TurnRun } from "./turnRun";

export function attributeToTurns(
  report: FileReport,
  turns: readonly TurnRun[],
): FileReport[] {
  if (report.type !== "file.changed" || report.by !== undefined) {
    return [report];
  }
  const candidates = turns.flatMap((turn) =>
    turn.unclaimedEdits(report).map(({ editId, diffs }) => ({
      turn,
      by: { chatId: turn.chatId, turnId: turn.turnId, editId },
      diffs,
    })),
  );
  const writes = attributeWrite(report, candidates);
  for (const { turn, by } of candidates) {
    if (writes.some((write) => write.by === by)) turn.claim(by.editId);
  }
  return writes;
}
