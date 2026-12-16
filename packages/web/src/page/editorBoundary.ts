import { createEditor } from "@conotes/editor";
import type { EditorHandle, EditorOptions } from "@conotes/editor";

export type MountEditor = (
  place: HTMLElement,
  options: EditorOptions,
) => EditorHandle;

export const mountEditor: MountEditor = createEditor;
