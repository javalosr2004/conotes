import type { Attrs } from "prosemirror-model";

export function stringAttr(attrs: Attrs, name: string): string {
  const value: unknown = attrs[name];
  return typeof value === "string" ? value : "";
}

export function numberAttr(
  attrs: Attrs,
  name: string,
  fallback: number,
): number {
  const value: unknown = attrs[name];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function checkedAttr(attrs: Attrs): boolean | null {
  const value: unknown = attrs.checked;
  return typeof value === "boolean" ? value : null;
}

export function fileName(href: string): string {
  const path = href.replace(/[?#].*$/, "");
  const name = path.slice(path.lastIndexOf("/") + 1);
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}
