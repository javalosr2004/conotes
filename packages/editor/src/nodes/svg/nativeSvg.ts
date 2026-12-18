import DOMPurify from "dompurify";
import type { DOMPurify as Purifier } from "dompurify";

const drawable = new Set([
  "path",
  "line",
  "polyline",
  "polygon",
  "circle",
  "ellipse",
  "rect",
]);
const shown = new Set([...drawable, "text", "image", "use"]);
const outsideUrl = /url\(\s*(?!['"]?#)|@import|expression\(/i;
const localHref = /^(?:#|data:image\/(?:png|jpeg|gif|webp);)/i;

const sheet = `
:host { display: block; color: var(--ink); font-family: var(--sans); }
svg { display: block; margin: 0 auto; max-width: 100%; height: auto; overflow: visible; }
svg[viewBox] { width: 100%; max-height: var(--drawing-height, 70vh); }
@keyframes draw { to { stroke-dashoffset: 0; } }
@keyframes fade { from { opacity: 0; } }
@media (prefers-reduced-motion: no-preference) {
  .draw { stroke-dasharray: 1; stroke-dashoffset: 1; animation: draw 700ms var(--ease-out, ease-out) forwards; }
  .fade { animation: fade var(--fade-time, 350ms) var(--ease-out, ease-out) both; }
}
`;

type Win = Window & typeof globalThis;

const purifiers = new WeakMap<Win, Purifier>();

function purifierFor(window: Win): Purifier {
  const known = purifiers.get(window);
  if (known !== undefined) return known;
  const purifier = DOMPurify(window);
  purifier.addHook("uponSanitizeAttribute", (node, data) => {
    const name = data.attrName.toLowerCase();
    const isHref = name === "href" || name === "xlink:href";
    if (
      (isHref &&
        (node.localName === "a" || !localHref.test(data.attrValue.trim()))) ||
      outsideUrl.test(data.attrValue)
    ) {
      data.keepAttr = false;
    }
  });
  purifier.addHook("uponSanitizeElement", (node, data) => {
    if (data.tagName === "style" && outsideUrl.test(node.textContent ?? "")) {
      node.textContent = "";
    }
  });
  purifiers.set(window, purifier);
  return purifier;
}

export function cleanSvg(window: Win, source: string): SVGSVGElement | null {
  const fragment = purifierFor(window).sanitize(source, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ["foreignObject", "animate", "set", "animateMotion"],
    RETURN_DOM_FRAGMENT: true,
  });
  const svg = fragment?.querySelector("svg") ?? null;
  return svg instanceof window.SVGSVGElement ? svg : null;
}

function reveal(element: Element, window: Win): void {
  const name = element.localName;
  if (!shown.has(name)) {
    for (const child of element.children) reveal(child, window);
    return;
  }
  const style = window.getComputedStyle(element);
  const stroked =
    drawable.has(name) &&
    style.fill === "none" &&
    style.stroke !== "none" &&
    style.strokeDasharray === "none" &&
    !element.hasAttribute("pathLength");
  const kind = stroked ? "draw" : "fade";
  if (stroked) element.setAttribute("pathLength", "1");
  element.classList.add(kind);
  element.addEventListener(
    "animationend",
    () => {
      element.classList.remove(kind);
      if (stroked) element.removeAttribute("pathLength");
    },
    { once: true },
  );
}

function syncAttributes(current: Element, next: Element): void {
  for (const { name } of [...current.attributes]) {
    if (!next.hasAttribute(name)) current.removeAttribute(name);
  }
  for (const { name, value } of next.attributes) {
    if (current.getAttribute(name) !== value) current.setAttribute(name, value);
  }
}

function merge(
  current: Element,
  next: Element,
  entered: (element: Element) => void,
): void {
  syncAttributes(current, next);
  const incoming = [...next.childNodes];
  incoming.forEach((child, index) => {
    const existing = current.childNodes[index];
    if (
      existing instanceof Element &&
      child instanceof Element &&
      existing.localName === child.localName
    ) {
      merge(existing, child, entered);
    } else if (
      existing?.nodeType === child.nodeType &&
      !(child instanceof Element)
    ) {
      if (existing.nodeValue !== child.nodeValue) {
        existing.nodeValue = child.nodeValue;
      }
    } else {
      if (existing === undefined) current.append(child);
      else existing.replaceWith(child);
      if (child instanceof Element) entered(child);
    }
  });
  while (current.childNodes.length > incoming.length) {
    current.lastChild?.remove();
  }
}

export interface NativeSvg {
  readonly element: HTMLElement;
  show(source: string, animate: boolean): boolean;
}

export function createNativeSvg(doc: Document): NativeSvg {
  const window = doc.defaultView;
  const element = doc.createElement("div");
  element.className = "svg-canvas";
  const root = element.attachShadow({ mode: "open" });
  const style = doc.createElement("style");
  style.textContent = sheet;
  root.append(style);
  return {
    element,
    show(source, animate) {
      if (window === null) return false;
      const next = cleanSvg(window, source);
      if (next === null) return false;
      const entered = (added: Element): void => {
        if (animate) reveal(added, window);
      };
      const current = root.querySelector("svg");
      if (current === null) {
        root.append(next);
        entered(next);
      } else {
        merge(current, next, entered);
      }
      return true;
    },
  };
}
