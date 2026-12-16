import type { BlockKind, EditorCommand, MarkKind } from "@conotes/editor";
import type { IconName } from "../ui/icons";

export interface CommandItem {
  id: EditorCommand;
  label: string;
  icon: IconName;
  keywords: string;
}

export const blockItems: readonly (CommandItem & { id: BlockKind })[] = [
  { id: "paragraph", label: "Text", icon: "text", keywords: "paragraph plain" },
  {
    id: "heading1",
    label: "Heading 1",
    icon: "heading1",
    keywords: "title h1",
  },
  { id: "heading2", label: "Heading 2", icon: "heading2", keywords: "h2" },
  { id: "heading3", label: "Heading 3", icon: "heading3", keywords: "h3" },
  {
    id: "bulletList",
    label: "Bulleted list",
    icon: "bullets",
    keywords: "unordered ul",
  },
  {
    id: "orderedList",
    label: "Numbered list",
    icon: "numbers",
    keywords: "ordered ol",
  },
  { id: "taskList", label: "Task list", icon: "tasks", keywords: "todo check" },
  { id: "quote", label: "Quote", icon: "quote", keywords: "blockquote" },
  {
    id: "callout",
    label: "Callout",
    icon: "callout",
    keywords: "note tip warning alert",
  },
  { id: "codeBlock", label: "Code block", icon: "code", keywords: "pre fence" },
];

const turnIntoKinds: ReadonlySet<BlockKind> = new Set([
  "paragraph",
  "heading1",
  "heading2",
  "heading3",
  "bulletList",
  "orderedList",
  "taskList",
  "quote",
  "codeBlock",
]);

export const turnIntoItems = blockItems.filter((item) =>
  turnIntoKinds.has(item.id),
);

const extraItems: readonly CommandItem[] = [
  {
    id: "toggle",
    label: "Toggle",
    icon: "toggle",
    keywords: "details collapse fold",
  },
  { id: "table", label: "Table", icon: "table", keywords: "grid rows columns" },
  {
    id: "divider",
    label: "Divider",
    icon: "divider",
    keywords: "rule line hr separator",
  },
];

export const insertItems: readonly CommandItem[] = [
  ...blockItems.filter((item) => item.id !== "paragraph"),
  ...extraItems,
];

const slashList: readonly CommandItem[] = [...blockItems, ...extraItems];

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
  return slashList.filter((item) => {
    const haystack = `${item.label} ${item.keywords}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

export function blockLabel(kind: BlockKind | null): string {
  return blockItems.find((item) => item.id === kind)?.label ?? "Text";
}
