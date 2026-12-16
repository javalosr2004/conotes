import { z } from "zod";

interface NodeJson {
  type: string;
  attrs?: Record<string, unknown> | undefined;
  content?: NodeJson[] | undefined;
  text?: string | undefined;
  marks?:
    { type: string; attrs?: Record<string, unknown> | undefined }[] | undefined;
}

const nodeSchema: z.ZodType<NodeJson> = z.lazy(() =>
  z.looseObject({
    type: z.string(),
    attrs: z.record(z.string(), z.unknown()).optional(),
    content: z.array(nodeSchema).optional(),
    text: z.string().optional(),
    marks: z
      .array(
        z.looseObject({
          type: z.string(),
          attrs: z.record(z.string(), z.unknown()).optional(),
        }),
      )
      .optional(),
  }),
);

const blockTags: Record<string, string> = {
  paragraph: "p",
  blockquote: "blockquote",
  bullet_list: "ul",
  ordered_list: "ol",
  list_item: "li",
  horizontal_rule: "hr",
  table: "table",
  table_row: "tr",
  table_header: "th",
  table_cell: "td",
  toggle: "details",
  toggle_summary: "summary",
  hard_break: "br",
};

const markTags: Record<string, string> = {
  strong: "strong",
  em: "em",
  strike: "s",
  code: "code",
  link: "a",
};

function safeHref(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return /^(https?:|mailto:|[^:]*$)/i.test(value) ? value : null;
}

function stringAttr(node: NodeJson, name: string): string {
  const value = node.attrs?.[name];
  return typeof value === "string" ? value : "";
}

function textNode(node: NodeJson): Node {
  let result: Node = document.createTextNode(node.text ?? "");
  for (const mark of node.marks ?? []) {
    const tag = markTags[mark.type];
    if (tag === undefined) continue;
    const element = document.createElement(tag);
    if (tag === "a") {
      const href = safeHref(mark.attrs?.href);
      if (href !== null) element.setAttribute("href", href);
    }
    element.append(result);
    result = element;
  }
  return result;
}

function elementFor(node: NodeJson, fileUrl: (src: string) => string): Node {
  switch (node.type) {
    case "text":
      return textNode(node);
    case "heading": {
      const level = Math.min(Math.max(Number(node.attrs?.level), 1), 3);
      return document.createElement(`h${Number.isNaN(level) ? 1 : level}`);
    }
    case "code_block":
    case "svg":
    case "raw": {
      const pre = document.createElement("pre");
      pre.append(document.createElement("code"));
      return pre;
    }
    case "image": {
      const image = document.createElement("img");
      image.src = fileUrl(stringAttr(node, "src"));
      image.alt = stringAttr(node, "alt");
      return image;
    }
    case "callout": {
      const aside = document.createElement("blockquote");
      aside.dataset.callout = stringAttr(node, "kind");
      return aside;
    }
    case "page_chip":
    case "artifact": {
      const link = document.createElement("a");
      const href = safeHref(node.attrs?.href);
      if (href !== null) link.setAttribute("href", href);
      const title = stringAttr(node, "title");
      link.textContent = title !== "" ? title : (href ?? "");
      return link;
    }
    case "list_item": {
      const item = document.createElement("li");
      const checked = node.attrs?.checked;
      if (typeof checked === "boolean") item.dataset.checked = String(checked);
      return item;
    }
    default:
      return document.createElement(blockTags[node.type] ?? "div");
  }
}

function build(node: NodeJson, fileUrl: (src: string) => string): Node {
  const element = elementFor(node, fileUrl);
  const target =
    element instanceof HTMLPreElement ? element.firstChild : element;
  if (target === null) return element;
  for (const child of node.content ?? [])
    target.appendChild(build(child, fileUrl));
  return element;
}

export function renderDoc(
  doc: unknown,
  fileUrl: (src: string) => string,
): DocumentFragment {
  const fragment = document.createDocumentFragment();
  const parsed = nodeSchema.safeParse(doc);
  if (!parsed.success) return fragment;
  for (const child of parsed.data.content ?? []) {
    fragment.append(build(child, fileUrl));
  }
  if (fragment.childNodes.length === 0) {
    fragment.append(document.createElement("p"));
  }
  return fragment;
}
