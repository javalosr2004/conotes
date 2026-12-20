import type { CommentAnchor, StepJson } from "@conotes/protocol";
import type { PreviewStart, StepOrigin } from "./agentEdits";
import type { EditorCommand } from "./commands/editorCommands";
import type { HeldPlace } from "./plugins/heldPlaces";
import type { CardSlot } from "./plugins/cardSlot";
import type { Box } from "./plugins/blockSelection";
import type { HighlightRange } from "./plugins/commentHighlights";
import type { Peer } from "./plugins/presence";
import type { Rect } from "./view/rects";
export interface EditorHandle {
  receiveSteps(
    steps: readonly StepJson[],
    clientId: string,
    origin?: StepOrigin,
  ): void;
  resendSteps(): void;
  version(): number;
  hasPending(): boolean;
  rebase(doc: unknown, version: number): void;
  setPeers(peers: readonly Peer[]): void;
  setThreads(ranges: readonly HighlightRange[]): void;
  setThread(id: string, range: HighlightRange | null): void;
  setActiveThread(threadId: string | null): void;
  selectionAnchor(): CommentAnchor | null;
  startComment(): CommentAnchor | null;
  endComment(): void;
  threadRect(threadId: string): Rect | null;
  showCardIn(slot: CardSlot | null): void;
  startPreview(preview: PreviewStart): void;
  previewText(editId: string, delta: string): void;
  endPreview(editId: string): void;
  setTitle(title: string): void;
  focusTitle(): void;
  follow(clientId: string | null): void;
  run(command: EditorCommand): boolean;
  can(command: EditorCommand): boolean;
  markdown(): string;
  selectedText(): string;
  insertMarkdown(text: string): boolean;
  chooseSlash(command?: EditorCommand): boolean;
  chooseWiki(target: string): boolean;
  chooseMention(label: string, href: string): boolean;
  setLink(href: string | null): boolean;
  holdPlace(label: string): HeldPlace | null;
  selectionRect(): Rect | null;
  blockElement(id: string): HTMLElement | null;
  scrollToBlock(id: string): void;
  focus(): void;
  writeBelow(y: number): boolean;
  selectBlocksIn(box: Box): void;
  destroy(): void;
}
