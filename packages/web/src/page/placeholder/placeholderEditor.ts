import type {
  BlockKind,
  EditorCommand,
  EditorInstance,
  EditorOptions,
  MarkKind,
  OutlineHeading,
  SlashKey,
} from "../editorBoundary";
import { renderDoc } from "./renderDoc";

const slashKeys = new Set<string>([
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  "Enter",
  "Escape",
  "Tab",
]);

const blockTag: Record<BlockKind, string> = {
  paragraph: "p",
  heading1: "h1",
  heading2: "h2",
  heading3: "h3",
  bulletList: "p",
  orderedList: "p",
  taskList: "p",
  quote: "blockquote",
  codeBlock: "pre",
};

const markNative: Record<Exclude<MarkKind, "code">, string> = {
  bold: "bold",
  italic: "italic",
  strike: "strikeThrough",
};

function isSlashKey(key: string): key is SlashKey {
  return slashKeys.has(key);
}

function nativeCommand(name: string, value?: string): void {
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  document.execCommand(name, false, value);
}

function nativeState(name: string): boolean {
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  return document.queryCommandState(name);
}

function blockOf(root: HTMLElement, node: Node | null): HTMLElement | null {
  let current =
    node instanceof HTMLElement ? node : (node?.parentElement ?? null);
  while (current !== null && current.parentElement !== root) {
    if (current === root) return null;
    current = current.parentElement;
  }
  return current;
}

function blockKindOf(root: HTMLElement, node: Node | null): BlockKind {
  const element = node instanceof Element ? node : node?.parentElement;
  const inside = element?.closest("li, h1, h2, h3, blockquote, pre");
  if (inside === null || inside === undefined || !root.contains(inside)) {
    return "paragraph";
  }
  switch (inside.tagName) {
    case "H1":
      return "heading1";
    case "H2":
      return "heading2";
    case "H3":
      return "heading3";
    case "BLOCKQUOTE":
      return "quote";
    case "PRE":
      return "codeBlock";
    default:
      return inside.parentElement?.tagName === "OL"
        ? "orderedList"
        : "bulletList";
  }
}

function headingsOf(root: HTMLElement): OutlineHeading[] {
  return [
    ...root.querySelectorAll(":scope > h1, :scope > h2, :scope > h3"),
  ].map((heading) => ({
    level: Number(heading.tagName.slice(1)),
    text: heading.textContent.trim(),
  }));
}

function slashQuery(root: HTMLElement, range: Range): string | null {
  if (!range.collapsed) return null;
  const block = blockOf(root, range.startContainer);
  if (block === null) return null;
  const before = document.createRange();
  before.setStart(block, 0);
  before.setEnd(range.startContainer, range.startOffset);
  const match = /^\/([\p{L}\d ]{0,24})$/u.exec(before.toString());
  return match?.[1] ?? null;
}

function toggleCode(range: Range): void {
  const text = range.toString();
  if (text === "") return;
  const code = document.createElement("code");
  code.textContent = text;
  nativeCommand("insertHTML", code.outerHTML);
}

export function mountPlaceholderEditor(
  element: HTMLElement,
  options: EditorOptions,
): EditorInstance {
  const root = document.createElement("div");
  root.className = "prose";
  root.append(renderDoc(options.doc, options.fileUrl));
  element.append(root);
  const events = options.events;
  if (!options.editable || events === null) {
    return {
      run: () => undefined,
      selectionRect: () => null,
      slashRect: () => null,
      headingElement: () => null,
      focus: () => undefined,
      destroy: () => {
        root.remove();
      },
    };
  }

  root.contentEditable = "true";
  root.spellcheck = true;
  root.setAttribute("role", "textbox");
  root.setAttribute("aria-multiline", "true");
  root.setAttribute("aria-label", options.label);
  let saved: Range | null = null;
  let slash: string | null = null;
  let outline = "";

  const currentRange = (): Range | null => {
    const selection = window.getSelection();
    if (selection === null || selection.rangeCount === 0) return null;
    const range = selection.getRangeAt(0);
    return root.contains(range.commonAncestorContainer) ? range : null;
  };

  const publishOutline = (): void => {
    const headings = headingsOf(root);
    const key = JSON.stringify(headings);
    if (key === outline) return;
    outline = key;
    events.outline(headings);
  };

  const publishSelection = (): void => {
    const range = currentRange();
    if (range === null) {
      if (saved !== null) {
        events.selection({
          empty: saved.collapsed,
          focused: false,
          block: blockKindOf(root, saved.startContainer),
          marks: [],
        });
      }
      return;
    }
    saved = range.cloneRange();
    const marks = (["bold", "italic", "strike"] as const).filter((mark) =>
      nativeState(markNative[mark]),
    );
    events.selection({
      empty: range.collapsed,
      focused: document.activeElement === root,
      block: blockKindOf(root, range.startContainer),
      marks,
    });
    const query = slashQuery(root, range);
    if (query !== slash) {
      slash = query;
      events.slash(query);
    }
  };

  const restore = (): Range | null => {
    root.focus({ preventScroll: true });
    const selection = window.getSelection();
    if (saved !== null && selection !== null) {
      selection.removeAllRanges();
      selection.addRange(saved);
    }
    return saved;
  };

  const clearSlash = (range: Range): void => {
    const block = blockOf(root, range.startContainer);
    if (block === null) return;
    const remove = document.createRange();
    remove.setStart(block, 0);
    remove.setEnd(range.startContainer, range.startOffset);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(remove);
    nativeCommand("delete");
  };

  const run = (
    command: EditorCommand,
    how?: { replaceSlash: boolean },
  ): void => {
    const range = restore();
    if (how?.replaceSlash === true && range !== null) clearSlash(range);
    switch (command.kind) {
      case "undo":
      case "redo":
      case "divider":
        nativeCommand(
          command.kind === "divider" ? "insertHorizontalRule" : command.kind,
        );
        break;
      case "mark":
        if (command.mark === "code") {
          if (range !== null) toggleCode(range);
        } else nativeCommand(markNative[command.mark]);
        break;
      case "block":
        if (command.block === "bulletList" || command.block === "taskList") {
          nativeCommand("insertUnorderedList");
        } else if (command.block === "orderedList") {
          nativeCommand("insertOrderedList");
        } else nativeCommand("formatBlock", blockTag[command.block]);
        break;
    }
    publishOutline();
    publishSelection();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (slash === null || !isSlashKey(event.key)) return;
    if (events.slashKey(event.key)) event.preventDefault();
  };
  const onInput = (): void => {
    publishOutline();
    publishSelection();
  };
  const onBlur = (): void => {
    publishSelection();
  };
  document.addEventListener("selectionchange", publishSelection);
  root.addEventListener("keydown", onKeyDown);
  root.addEventListener("input", onInput);
  root.addEventListener("focus", publishSelection);
  root.addEventListener("blur", onBlur);
  nativeCommand("styleWithCSS", "false");
  publishOutline();

  const rangeRect = (range: Range | null): DOMRect | null => {
    if (range === null) return null;
    const rect = range.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) return rect;
    const node = range.startContainer;
    const element = node instanceof Element ? node : node.parentElement;
    return element?.getBoundingClientRect() ?? null;
  };

  return {
    run,
    selectionRect: () => rangeRect(saved),
    slashRect: () => rangeRect(saved),
    headingElement: (index) => {
      const heading = root.querySelectorAll(
        ":scope > h1, :scope > h2, :scope > h3",
      )[index];
      return heading instanceof HTMLElement ? heading : null;
    },
    focus: () => {
      root.focus();
    },
    destroy: () => {
      document.removeEventListener("selectionchange", publishSelection);
      root.remove();
    },
  };
}
