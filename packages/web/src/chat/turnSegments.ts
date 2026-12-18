import type {
  EditPart,
  PermissionPart,
  PluginPart,
  QuestionPart,
  ShownPart,
  StepPart,
  TurnState,
} from "@conotes/core";

export type Segment =
  | { kind: "text"; key: string; text: string; streaming: boolean }
  | { kind: "steps"; key: string; steps: StepPart[] }
  | { kind: "edit"; key: string; part: EditPart }
  | { kind: "permission"; key: string; part: PermissionPart }
  | { kind: "question"; key: string; part: QuestionPart }
  | { kind: "plugin"; key: string; part: PluginPart }
  | { kind: "shown"; key: string; part: ShownPart };

function shownByEdits(turn: TurnState): Set<string> {
  const steps = new Set<string>();
  for (const part of turn.parts) {
    if (part.kind === "edit" && part.stepId !== null) steps.add(part.stepId);
  }
  return steps;
}

export function turnSegments(turn: TurnState): Segment[] {
  const segments: Segment[] = [];
  const hidden = shownByEdits(turn);
  for (const [index, part] of turn.parts.entries()) {
    const key = `${part.kind}-${String(index)}`;
    const last = segments.at(-1);
    switch (part.kind) {
      case "text":
        segments.push({ kind: "text", key, text: part.text, streaming: false });
        break;
      case "step":
        if (hidden.has(part.stepId)) break;
        if (last?.kind === "steps") last.steps.push(part);
        else segments.push({ kind: "steps", key, steps: [part] });
        break;
      case "edit":
        segments.push({ kind: "edit", key, part });
        break;
      case "permission":
        segments.push({ kind: "permission", key, part });
        break;
      case "question":
        segments.push({ kind: "question", key, part });
        break;
      case "plugin":
        segments.push({ kind: "plugin", key, part });
        break;
      case "shown":
        segments.push({ kind: "shown", key, part });
        break;
    }
  }
  if (turn.draft === "") return segments;
  const last = segments.at(-1);
  if (last?.kind === "text" && turn.parts.at(-1)?.kind === "text") {
    last.text += turn.draft;
    last.streaming = true;
  } else {
    segments.push({
      kind: "text",
      key: `text-${String(turn.parts.length)}`,
      text: turn.draft,
      streaming: true,
    });
  }
  return segments;
}

export function undoableEdits(turn: TurnState): number {
  return turn.parts.filter(
    (part) => part.kind === "edit" && part.status === "applied",
  ).length;
}
