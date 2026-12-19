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
  const byTyped = new Map(known.map((item) => [`@${item.label}`, item]));
  if (byTyped.size === 0) return { body, chatId: null };
  const pattern = new RegExp(
    `(?:${[...byTyped.keys()]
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
