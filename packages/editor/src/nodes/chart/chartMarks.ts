import type { Bar, ChartLayout, Path } from "./chartLayout";

const svgNamespace = "http://www.w3.org/2000/svg";

export type Attrs = Record<string, string | number>;

export function svgElement(
  doc: Document,
  tag: string,
  attrs: Attrs,
  text?: string,
): SVGElement {
  const element = doc.createElementNS(svgNamespace, tag);
  for (const [name, value] of Object.entries(attrs)) {
    element.setAttribute(name, String(value));
  }
  if (text !== undefined) element.textContent = text;
  return element;
}

function barPath({ x, y, w, h, round }: Bar): string {
  const r = round === "none" ? 0 : Math.min(4, w / 2, h);
  if (round === "bottom") {
    return `M${x},${y}h${w}v${h - r}q0,${r} ${-r},${r}h${2 * r - w}q${-r},0 ${-r},${-r}z`;
  }
  return `M${x},${y + h}v${r - h}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}v${h - r}z`;
}

const through = (points: readonly { x: number; y: number }[]): string =>
  points.map(({ x, y }) => `${x},${y}`).join("L");

function areaPath(path: Path): string {
  const back = path.points.toReversed().map(({ x, base }) => ({ x, y: base }));
  return `M${through([...path.points, ...back])}Z`;
}

export function drawChart(
  doc: Document,
  layout: ChartLayout,
  title: string,
): SVGElement {
  const svg = svgElement(doc, "svg", {
    class: "chart-svg",
    viewBox: `0 0 ${layout.width} ${layout.height}`,
    width: layout.width,
    height: layout.height,
    role: "img",
    "aria-label": title === "" ? "Chart" : title,
  });
  const add = (tag: string, attrs: Attrs, text?: string): void => {
    svg.append(svgElement(doc, tag, attrs, text));
  };
  for (const tick of layout.ticks) {
    add("line", {
      class: tick.label === "0" ? "chart-zero" : "chart-grid",
      x1: layout.plotLeft,
      x2: layout.plotRight,
      y1: tick.y,
      y2: tick.y,
    });
    add(
      "text",
      {
        class: "chart-axis",
        x: layout.plotLeft - 8,
        y: tick.y + 4,
        "text-anchor": "end",
      },
      tick.label,
    );
  }
  for (const tick of layout.xTicks) {
    tick.lines.forEach((line, index) => {
      add(
        "text",
        {
          class: "chart-axis",
          x: tick.x,
          y: layout.labelY + index * 14,
          "text-anchor": "middle",
          opacity: tick.opacity,
        },
        line,
      );
    });
  }
  for (const bar of layout.bars) {
    add("path", { class: `chart-bar slot-${bar.slot}`, d: barPath(bar) });
  }
  for (const path of layout.paths) {
    if (path.points.length === 0) continue;
    if (path.area) {
      add("path", { class: `chart-area slot-${path.slot}`, d: areaPath(path) });
    }
    add("path", {
      class: `chart-line slot-${path.slot}`,
      d: `M${through(path.points)}`,
    });
  }
  for (const { slot, x1, y1, x2, y2 } of layout.rules) {
    const color = slot === null ? "" : ` slot-${slot}`;
    add("line", { class: `chart-rule${color}`, x1, y1, x2, y2 });
  }
  for (const dot of layout.dots) {
    add("circle", {
      class: `chart-dot slot-${dot.slot}`,
      cx: dot.x,
      cy: dot.y,
      r: 4,
    });
  }
  for (const label of layout.labels) {
    const atEdge = label.x > layout.plotRight - 12;
    add(
      "text",
      {
        class: "chart-value",
        x: label.x,
        y: label.y,
        "text-anchor": atEdge ? "end" : "middle",
        opacity: label.opacity ** 3,
      },
      label.text,
    );
  }
  return svg;
}
