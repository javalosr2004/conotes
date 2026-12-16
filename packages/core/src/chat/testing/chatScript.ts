import fc from "fast-check";
import type { ChatEvent, StopReason } from "@conotes/protocol";

export const chatId = "5a6b7c8d-9e0f-4a1b-9c2d-3e4f5a6b7c8d";
export const at = "2026-12-15T10:30:00.000Z";
export const agent = { runtimeId: "mac", agent: "claude-code" };

export const turnIds = [
  "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
  "3d4e5f6a-7b8c-4d9e-8f0a-1b2c3d4e5f6a",
  "6f7a8b9c-0d1e-4f2a-8b3c-4d5e6f7a8b9c",
];

export type Action =
  | { kind: "delta"; text: string }
  | { kind: "cut"; size: number }
  | { kind: "step" }
  | { kind: "stepUpdate" }
  | { kind: "stepFinish"; ok: boolean }
  | { kind: "streamEdit"; artifact: boolean }
  | { kind: "editClose"; ok: boolean }
  | { kind: "toolEdit" }
  | { kind: "permission" }
  | { kind: "answer" }
  | { kind: "question" }
  | { kind: "source"; n: number }
  | { kind: "shown" };

export type Ending = StopReason | "failed";

export interface TurnScript {
  actions: Action[];
  ending: Ending;
}

const text = fc.constantFrom("Hi", " there", "\n\n", "- item\n", "`x`", "é");

const action: fc.Arbitrary<Action> = fc.oneof(
  {
    weight: 6,
    arbitrary: text.map((t) => ({ kind: "delta" as const, text: t })),
  },
  {
    weight: 2,
    arbitrary: fc
      .integer({ min: 1, max: 8 })
      .map((size) => ({ kind: "cut" as const, size })),
  },
  fc.constant({ kind: "step" as const }),
  fc.constant({ kind: "stepUpdate" as const }),
  fc.boolean().map((ok) => ({ kind: "stepFinish" as const, ok })),
  fc.boolean().map((artifact) => ({ kind: "streamEdit" as const, artifact })),
  fc.boolean().map((ok) => ({ kind: "editClose" as const, ok })),
  fc.constant({ kind: "toolEdit" as const }),
  fc.constant({ kind: "permission" as const }),
  fc.constant({ kind: "answer" as const }),
  fc.constant({ kind: "question" as const }),
  fc.integer({ min: 0, max: 2 }).map((n) => ({ kind: "source" as const, n })),
  fc.constant({ kind: "shown" as const }),
);

export const turnScript: fc.Arbitrary<TurnScript> = fc.record({
  actions: fc.array(action, { maxLength: 40 }),
  ending: fc.constantFrom<Ending>(
    "end_turn",
    "cancelled",
    "max_tokens",
    "refusal",
    "failed",
  ),
});

export const chatScript = fc.array(turnScript, { minLength: 1, maxLength: 3 });

class TurnStream {
  readonly events: ChatEvent[] = [];
  private draft = "";
  private steps = 0;
  private edits = 0;
  private asks = 0;
  private openEdit: { editId: string; path: string; artifact: boolean } | null =
    null;
  private waiting: string[] = [];

  constructor(private readonly turnId: string) {}

  saved(event: ChatEvent): void {
    this.flush(this.draft.length);
    this.events.push(event);
  }

  flush(size: number): void {
    const cut = this.draft.slice(0, size);
    if (cut === "") return;
    this.draft = this.draft.slice(cut.length);
    this.events.push({ type: "text", turnId: this.turnId, at, text: cut });
  }

  closeEdit(ok: boolean): void {
    const open = this.openEdit;
    if (open === null) return;
    this.openEdit = null;
    const base = { turnId: this.turnId, at, editId: open.editId };
    this.saved(
      ok
        ? { type: "edit.applied", ...base, path: open.path, version: 3 }
        : { type: "edit.rejected", ...base, path: open.path, reason: "No" },
    );
  }

  play(item: Action): void {
    const base = { turnId: this.turnId, at };
    const stepId = `s${String(this.steps)}`;
    switch (item.kind) {
      case "delta":
        if (this.openEdit === null) {
          this.draft += item.text;
          this.events.push({ type: "text.delta", ...base, delta: item.text });
        } else {
          const { editId, path, artifact } = this.openEdit;
          this.events.push({
            type: artifact ? "artifact.writing" : "edit.writing",
            ...base,
            editId,
            path,
            delta: item.text,
          });
        }
        return;
      case "cut":
        this.flush(item.size);
        return;
      case "step":
        this.steps += 1;
        this.saved({
          type: "step.started",
          ...base,
          stepId: `s${String(this.steps)}`,
          title: "Reading",
          kind: "read",
          paths: [],
        });
        return;
      case "stepUpdate":
        this.saved({
          type: "step.updated",
          ...base,
          stepId,
          title: "Read Roadmap.md",
          paths: ["Roadmap.md"],
        });
        return;
      case "stepFinish":
        this.saved({
          type: "step.finished",
          ...base,
          stepId,
          status: item.ok ? "completed" : "failed",
        });
        return;
      case "streamEdit": {
        this.closeEdit(true);
        this.edits += 1;
        const editId = `e${String(this.edits)}`;
        const path = item.artifact ? "Roadmap/chart.svg" : "Roadmap.md";
        this.saved({
          type: "edit.started",
          ...base,
          editId,
          path,
          via: "stream",
          stepId: null,
        });
        this.openEdit = { editId, path, artifact: item.artifact };
        return;
      }
      case "editClose":
        this.closeEdit(item.ok);
        return;
      case "toolEdit": {
        this.closeEdit(true);
        this.edits += 1;
        const editId = `e${String(this.edits)}`;
        const edit = { ...base, editId, path: "Roadmap.md" };
        this.saved({ type: "edit.started", ...edit, via: "tool", stepId });
        this.saved({ type: "edit.applied", ...edit, version: 4 });
        return;
      }
      case "permission":
      case "question": {
        this.closeEdit(true);
        this.asks += 1;
        const id = `a${String(this.asks)}`;
        this.waiting.push(id);
        this.saved(
          item.kind === "permission"
            ? {
                type: "permission.asked",
                ...base,
                requestId: id,
                title: "Run it",
                stepId: null,
                options: [
                  { optionId: "ok", name: "Allow", kind: "allow_once" },
                ],
              }
            : { type: "question.asked", ...base, questionId: id, text: "Q?" },
        );
        return;
      }
      case "answer": {
        const id = this.waiting.shift();
        if (id === undefined) return;
        const isQuestion = this.events.some(
          (event) => event.type === "question.asked" && event.questionId === id,
        );
        this.saved(
          isQuestion
            ? {
                type: "question.answered",
                ...base,
                questionId: id,
                answer: "Yes",
                answeredBy: "ana",
              }
            : {
                type: "permission.answered",
                ...base,
                requestId: id,
                optionId: "ok",
                answeredBy: "ana",
              },
        );
        return;
      }
      case "source":
        this.saved({
          type: "source.found",
          ...base,
          url: `https://example.com/${String(item.n)}`,
        });
        return;
      case "shown":
        this.saved({ type: "page.shown", ...base, path: "Roadmap.md" });
        return;
    }
  }

  end(ending: Ending): void {
    this.closeEdit(true);
    const base = { turnId: this.turnId, at };
    this.saved(
      ending === "failed"
        ? { type: "turn.failed", ...base, error: "The agent exited" }
        : { type: "turn.finished", ...base, stopReason: ending },
    );
  }
}

export function chatEvents(scripts: readonly TurnScript[]): ChatEvent[] {
  const events: ChatEvent[] = [
    { type: "chat.created", at, title: "Chat", owner: "ana", agent },
  ];
  scripts.forEach((script, index) => {
    const turnId = turnIds[index % turnIds.length] ?? "";
    events.push({
      type: "turn.queued",
      turnId,
      at,
      startedBy: "ana",
      agent,
      trigger: { kind: "message", text: "Go", context: null },
    });
  });
  scripts.forEach((script, index) => {
    const turnId = turnIds[index % turnIds.length] ?? "";
    const stream = new TurnStream(turnId);
    stream.saved({ type: "turn.started", turnId, at });
    for (const item of script.actions) stream.play(item);
    stream.end(script.ending);
    events.push(...stream.events);
  });
  return events;
}
