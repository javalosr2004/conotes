import type { Node } from "prosemirror-model";
import { escapeText, linkDestination, serializeInline } from "./inline";
import { canonicalChart } from "./normalize";

const bulletMarkers = ["-", "*"];
const orderedDelimiters = [".", ")"];

function stringAttr(node: Node, name: string): string {
  const value: unknown = node.attrs[name];
  return typeof value === "string" ? value : "";
}

function prefixLines(
  text: string,
  first: string,
  rest: string,
  blank: string,
): string {
  const lines = text.split("\n");
  let out = "";
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    if (index > 0) out += "\n";
    if (line === "") out += index === 0 ? first.trimEnd() : blank;
    else out += (index === 0 ? first : rest) + line;
  }
  return out;
}

export function listMarker(text: string): string | null {
  const bullet = /^ {0,3}([-*+])(?:[ \t\n]|$)/.exec(text);
  if (bullet !== null) return bullet[1] ?? null;
  const ordered = /^ {0,3}\d{1,9}([.)])(?:[ \t\n]|$)/.exec(text);
  return ordered?.[1] ?? null;
}

function sameListKind(a: Node | null, b: Node): boolean {
  return (
    a !== null &&
    a.type === b.type &&
    (b.type.name === "bullet_list" || b.type.name === "ordered_list")
  );
}

function chooseMarker(
  choices: readonly string[],
  avoid: string | null,
): string {
  return choices.find((choice) => choice !== avoid) ?? choices[0] ?? "-";
}

function startsWithText(list: Node): boolean {
  const first = list.firstChild?.firstChild;
  return first?.type.name === "paragraph" && first.childCount > 0;
}

function isTightList(list: Node): boolean {
  let tight = true;
  list.forEach((item) => {
    item.forEach((child, _offset, index) => {
      const allowed =
        index === 0
          ? child.type.name === "paragraph" && child.childCount > 0
          : startsWithText(child) &&
            (child.type.name === "bullet_list" ||
              (child.type.name === "ordered_list" && child.attrs.order === 1));
      if (!allowed) tight = false;
    });
  });
  return tight;
}

function codeFence(content: string, info: string): string {
  let longest = 0;
  for (const run of content.match(/^[ \t]*(`{3,}|~{3,})/gm) ?? []) {
    longest = Math.max(longest, run.trim().length);
  }
  const char = info.includes("`") ? "~" : "`";
  const fence = char.repeat(Math.max(3, longest + 1));
  const space = info.startsWith(char) ? " " : "";
  return `${fence}${space}${info}\n${content === "" ? "" : `${content}\n`}${fence}`;
}

export function serializeBlocks(
  parent: Node,
  html: boolean,
  separator: string,
  from = 0,
): string {
  let out = "";
  let previous: Node | null = null;
  let previousText = "";
  parent.forEach((child, _offset, index) => {
    if (index < from) return;
    const avoid = sameListKind(previous, child)
      ? listMarker(previousText)
      : null;
    const text = serializeBlock(child, avoid, html);
    if (index > from) out += separator;
    out += text;
    previous = child;
    previousText = text;
  });
  return out;
}

function serializeList(
  list: Node,
  avoid: string | null,
  html: boolean,
): string {
  const tight = isTightList(list);
  const ordered = list.type.name === "ordered_list";
  const order: unknown = list.attrs.order;
  const start = typeof order === "number" ? order : 1;
  const symbol = chooseMarker(
    ordered ? orderedDelimiters : bulletMarkers,
    avoid,
  );
  let out = "";
  list.forEach((item, _offset, index) => {
    const marker = ordered ? `${start + index}${symbol}` : symbol;
    const checked: unknown = item.attrs.checked;
    const task = checked === true ? "[x] " : checked === false ? "[ ] " : "";
    const indent = " ".repeat(marker.length + 1);
    let body = serializeBlocks(item, html, tight ? "\n" : "\n\n");
    const first = item.firstChild?.type.name;
    if (first === "horizontal_rule") body = body.replace(/^---/, "___");
    if (first === "bullet_list" || first === "ordered_list") body = `\n${body}`;
    if (index > 0) out += tight ? "\n" : "\n\n";
    out += prefixLines(task + body, `${marker} `, indent, "");
  });
  return out;
}

function alignmentRule(align: string): string {
  if (align === "left") return ":--";
  if (align === "right") return "--:";
  if (align === "center") return ":-:";
  return "---";
}

function serializeTable(table: Node, html: boolean): string {
  const rows: string[] = [];
  const rules: string[] = [];
  table.forEach((row, _offset, rowIndex) => {
    const cells: string[] = [];
    row.forEach((cell) => {
      const text = serializeInline(cell, html);
      cells.push(text === "" ? " " : text);
      if (rowIndex === 0) rules.push(alignmentRule(stringAttr(cell, "align")));
    });
    rows.push(`| ${cells.join(" | ")} |`);
  });
  rows.splice(1, 0, `| ${rules.join(" | ")} |`);
  return rows.join("\n");
}

function serializeToggle(toggle: Node, html: boolean): string {
  const summary = (toggle.firstChild?.textContent ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "&#10;");
  const body = serializeBlocks(toggle, html, "\n\n", 1);
  const inner = body === "" ? "" : `${body}\n\n`;
  return `<details>\n<summary>${summary}</summary>\n\n${inner}</details>`;
}

function serializeHeading(heading: Node, html: boolean): string {
  const text = serializeInline(heading, html);
  const hashes = "#".repeat(Number(heading.attrs.level));
  return text === ""
    ? hashes
    : `${hashes} ${text.replace(/(^|[^\\])((?:\\\\)*)#$/, "$1$2\\#")}`;
}

export function serializeBlock(
  node: Node,
  avoidMarker: string | null,
  html: boolean,
): string {
  switch (node.type.name) {
    case "paragraph":
      return serializeInline(node, html);
    case "heading":
      return serializeHeading(node, html);
    case "blockquote":
      return prefixLines(serializeBlocks(node, html, "\n\n"), "> ", "> ", ">");
    case "callout": {
      const marker = `> [!${stringAttr(node, "kind").toUpperCase()}]`;
      const body = serializeBlocks(node, html, "\n\n");
      if (body === "") return marker;
      const spacer = node.firstChild?.type.name === "paragraph" ? "" : "\n";
      return `${marker}\n${prefixLines(spacer + body, "> ", "> ", ">")}`;
    }
    case "bullet_list":
    case "ordered_list":
      return serializeList(node, avoidMarker, html);
    case "code_block":
      return codeFence(node.textContent, stringAttr(node, "language"));
    case "svg":
      return codeFence(node.textContent, "svg");
    case "chart":
      return codeFence(
        JSON.stringify(canonicalChart(node.attrs.spec), null, 2),
        "chart",
      );
    case "horizontal_rule":
      return "---";
    case "toggle":
      return serializeToggle(node, html);
    case "artifact":
    case "page_chip": {
      const href = linkDestination(stringAttr(node, "href"), null);
      const embed = node.attrs.inline === true ? "!" : "";
      return `${embed}[${escapeText(stringAttr(node, "title"))}](${href})`;
    }
    case "table":
      return serializeTable(node, html);
    case "raw":
      return node.textContent;
    default:
      return serializeBlocks(node, html, "\n\n");
  }
}
