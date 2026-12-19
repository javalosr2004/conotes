import { mentionMarkdown } from "@conotes/core";
import type { MentionChoice } from "./mentionChoices";

export type Mentionable = Pick<MentionChoice, "label" | "target" | "chat">;

function literal(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function withMentions(
  body: string,
  known: readonly Mentionable[],
): { body: string; chatId: string | null } {
  const byTyped = new Map<string, Mentionable>();
  for (const item of known) {
    const typed = `@${item.label}`;
    if (byTyped.get(typed)?.chat === undefined) byTyped.set(typed, item);
  }
  if (byTyped.size === 0) return { body, chatId: null };
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}_])(?:${[...byTyped.keys()]
      .toSorted((a, b) => b.length - a.length)
      .map(literal)
      .join("|")})(?![\\p{L}\\p{N}_])`,
    "gu",
  );
  let chatId: string | null = null;
  const written = body.replace(pattern, (typed) => {
    const item = byTyped.get(typed);
    if (item === undefined) return typed;
    chatId ??= item.chat?.id ?? null;
    return mentionMarkdown(item.chat?.agentName ?? typed, item.target);
  });
  return { body: written, chatId };
}
