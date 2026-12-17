import { mentionMarkdown } from "@conotes/core";
import type { MentionTarget } from "@conotes/core";

function literal(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function withMentions(
  body: string,
  picked: readonly { label: string; target: MentionTarget }[],
): string {
  const byTyped = new Map(
    picked.map((pick) => [`@${pick.label}`, pick.target]),
  );
  if (byTyped.size === 0) return body;
  const pattern = new RegExp(
    [...byTyped.keys()]
      .toSorted((a, b) => b.length - a.length)
      .map(literal)
      .join("|"),
    "g",
  );
  return body.replace(pattern, (typed) => {
    const target = byTyped.get(typed);
    return target === undefined ? typed : mentionMarkdown(typed, target);
  });
}
