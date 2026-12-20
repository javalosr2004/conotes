import { schema, mentionTarget, mentionIdOf } from "@conotes/core";
import type { Mention } from "@conotes/core";
import { Step, ReplaceStep, ReplaceAroundStep } from "prosemirror-transform";
export function typedMentions(steps: unknown[]): Mention[] {
  const found: Mention[] = [];
  for (const json of steps) {
    try {
      const step = Step.fromJSON(schema, json);
      if (!(step instanceof ReplaceStep || step instanceof ReplaceAroundStep))
        continue;
      step.slice.content.descendants((node) => {
        if (!node.isText) return;
        for (const mark of node.marks) {
          const href: unknown = mark.attrs.href;
          if (mark.type.name !== "link" || typeof href !== "string") continue;
          const target = mentionTarget(href),
            id = mentionIdOf(href);
          if (target?.kind === "agent" && id)
            found.push({
              id,
              target,
              label: node.textContent,
              context: node.textContent,
            });
        }
      });
    } catch {
      continue;
    }
  }
  return found;
}
