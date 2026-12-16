import type { HistoryEntry } from "../connection/localMessages";

export function versionTime(entry: HistoryEntry, now: Date): string {
  const at = new Date(entry.at);
  const sameDay = at.toDateString() === now.toDateString();
  const time = at.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  if (sameDay) return `Today, ${time}`;
  const date = at.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: at.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
  return `${date}, ${time}`;
}

export function versionAuthor(entry: HistoryEntry): string {
  return entry.kind === "turn"
    ? `Agent turn by ${entry.by}`
    : `Edited by ${entry.by}`;
}
