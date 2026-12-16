import type {
  BlockKind,
  EditorCommand,
  MarkKind,
} from "../page/editorBoundary";
import type { IconName } from "../ui/icons";

export interface CommandItem {
  id: string;
  label: string;
  icon: IconName;
  command: EditorCommand;
  keywords: string;
}

function block(
  block: BlockKind,
  label: string,
  icon: IconName,
  keywords: string,
): CommandItem {
  return {
    id: block,
    label,
    icon,
    command: { kind: "block", block },
    keywords,
  };
}

export const blockItems: readonly CommandItem[] = [
  block("paragraph", "Text", "text", "paragraph plain"),
  block("heading1", "Heading 1", "heading1", "title h1"),
  block("heading2", "Heading 2", "heading2", "subtitle h2"),
  block("heading3", "Heading 3", "heading3", "h3"),
  block("bulletList", "Bulleted list", "bullets", "unordered ul"),
  block("orderedList", "Numbered list", "numbers", "ordered ol"),
  block("taskList", "Task list", "tasks", "todo checkbox"),
  block("quote", "Quote", "quote", "blockquote"),
  block("codeBlock", "Code block", "code", "pre fence"),
];

export const dividerItem: CommandItem = {
  id: "divider",
  label: "Divider",
  icon: "divider",
  command: { kind: "divider" },
  keywords: "rule line hr separator",
};

export const markItems: readonly {
  mark: MarkKind;
  label: string;
  icon: IconName;
}[] = [
  { mark: "bold", label: "Bold", icon: "bold" },
  { mark: "italic", label: "Italic", icon: "italic" },
  { mark: "strike", label: "Strikethrough", icon: "strike" },
  { mark: "code", label: "Code", icon: "code" },
];

export function slashItems(query: string): readonly CommandItem[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return [...blockItems, dividerItem].filter((item) => {
    const haystack = `${item.label} ${item.keywords}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

export function blockLabel(kind: BlockKind): string {
  return blockItems.find((item) => item.id === kind)?.label ?? "Text";
}
