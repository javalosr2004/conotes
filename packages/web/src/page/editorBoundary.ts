import type { StepJson } from "@conotes/protocol";
import type { DocJson } from "./pageState";

export type BlockKind =
  | "paragraph"
  | "heading1"
  | "heading2"
  | "heading3"
  | "bulletList"
  | "orderedList"
  | "taskList"
  | "quote"
  | "codeBlock";

export type MarkKind = "bold" | "italic" | "strike" | "code";

export type EditorCommand =
  | { kind: "block"; block: BlockKind }
  | { kind: "mark"; mark: MarkKind }
  | { kind: "divider" }
  | { kind: "undo" }
  | { kind: "redo" };

export interface OutlineHeading {
  level: number;
  text: string;
}

export interface EditorSelection {
  empty: boolean;
  focused: boolean;
  block: BlockKind;
  marks: readonly MarkKind[];
}

export type SlashKey =
  "ArrowUp" | "ArrowDown" | "Home" | "End" | "Enter" | "Escape" | "Tab";

export interface EditorEvents {
  outline: (headings: readonly OutlineHeading[]) => void;
  selection: (selection: EditorSelection | null) => void;
  slash: (query: string | null) => void;
  slashKey: (key: SlashKey) => boolean;
  steps: (steps: readonly StepJson[]) => void;
}

export interface EditorOptions {
  doc: DocJson;
  editable: boolean;
  label: string;
  fileUrl: (src: string) => string;
  events: EditorEvents | null;
}

export interface EditorInstance {
  run: (command: EditorCommand, options?: { replaceSlash: boolean }) => void;
  selectionRect: () => DOMRect | null;
  slashRect: () => DOMRect | null;
  headingElement: (index: number) => HTMLElement | null;
  focus: () => void;
  destroy: () => void;
}

export type MountEditor = (
  element: HTMLElement,
  options: EditorOptions,
) => EditorInstance;
