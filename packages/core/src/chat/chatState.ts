import type {
  AgentChoice,
  Manifest,
  PermissionOption,
  StepKind,
  StopReason,
  ThreadPlace,
  TurnTrigger,
} from "@conotes/protocol";

export type TurnStatus =
  "queued" | "running" | "finished" | "failed" | "cancelled";

export interface TextPart {
  readonly kind: "text";
  readonly text: string;
}

export interface StepPart {
  readonly kind: "step";
  readonly stepId: string;
  readonly title: string;
  readonly toolKind: StepKind;
  readonly paths: readonly string[];
  readonly status: "running" | "completed" | "failed" | "stopped";
}

export interface EditPart {
  readonly kind: "edit";
  readonly editId: string;
  readonly path: string;
  readonly artifact: boolean;
  readonly via: "tool" | "stream" | null;
  readonly stepId: string | null;
  readonly status:
    "open" | "applied" | "empty" | "rejected" | "moved" | "undone";
  readonly version: number | null;
  readonly reason: string | null;
  readonly movedText: string | null;
  readonly writing: string;
}

export interface PermissionPart {
  readonly kind: "permission";
  readonly requestId: string;
  readonly title: string;
  readonly stepId: string | null;
  readonly options: readonly PermissionOption[];
  readonly status: "waiting" | "answered" | "expired";
  readonly optionId: string | null;
  readonly answeredBy: string | null;
}

export interface QuestionPart {
  readonly kind: "question";
  readonly questionId: string;
  readonly text: string;
  readonly choices: readonly string[] | null;
  readonly status: "waiting" | "answered" | "expired";
  readonly answer: string | null;
  readonly answeredBy: string | null;
}

export interface ShownPart {
  readonly kind: "shown";
  readonly path: string;
}

export interface PluginPart {
  readonly kind: "plugin";
  readonly proposalId: string;
  readonly manifest: Manifest;
  readonly replaces: string | null;
  readonly status: "waiting" | "installed" | "dismissed" | "failed" | "expired";
  readonly error: string | null;
}

export type TurnPart =
  | TextPart
  | StepPart
  | EditPart
  | PermissionPart
  | QuestionPart
  | PluginPart
  | ShownPart;

export interface Source {
  readonly url: string;
  readonly title: string | null;
}

export interface TurnSession {
  readonly runtimeId: string;
  readonly agent: string;
  readonly sessionId: string;
  readonly resumed: boolean;
}

export interface TurnState {
  readonly turnId: string;
  readonly status: TurnStatus;
  readonly startedBy: string;
  readonly agent: AgentChoice;
  readonly trigger: TurnTrigger;
  readonly queuedAt: string;
  readonly startedAt: string | null;
  readonly endedAt: string | null;
  readonly session: TurnSession | null;
  readonly stopReason: StopReason | null;
  readonly error: string | null;
  readonly parts: readonly TurnPart[];
  readonly sources: readonly Source[];
  readonly draft: string;
  readonly undone: { readonly by: string; readonly at: string } | null;
}

export interface ChatState {
  readonly chatId: string;
  readonly title: string;
  readonly owner: string | null;
  readonly agent: AgentChoice | null;
  readonly createdAt: string | null;
  readonly thread: ThreadPlace | null;
  readonly turns: readonly TurnState[];
}
