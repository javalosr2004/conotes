import type { ChartSpec } from "@conotes/protocol";
import { chartSpecSchema } from "@conotes/protocol";
import type { Node } from "prosemirror-model";
import type { NodeView } from "prosemirror-view";
import { formatValue, layoutChart, shownPoints } from "./chartLayout";
import type { ChartLayout } from "./chartLayout";

const svgNamespace = "http://www.w3.org/2000/svg";

export interface ChartElement {
  dom: HTMLElement;
  update(spec: ChartSpec, streaming: boolean): void;
  destroy(): void;
}

function svgElement(
  doc: Document,
  tag: string,
  attrs: Record<string, string | number>,
): SVGElement {
  const element = doc.createElementNS(svgNamespace, tag);
  for (const [name, value] of Object.entries(attrs)) {
    element.setAttribute(name, String(value));
  }
  return element;
}

function svgText(
  doc: Document,
  text: string,
  attrs: Record<string, string | number>,
): SVGElement {
  const element = svgElement(doc, "text", attrs);
  element.textContent = text;
  return element;
}

function drawMarks(
  doc: Document,
  svg: SVGElement,
  spec: ChartSpec,
  layout: ChartLayout,
): void {
  if (spec.type === "line") {
    const path = layout.points
      .map((point, index) => `${index === 0 ? "M" : "L"}${point.x},${point.y}`)
      .join(" ");
    svg.append(svgElement(doc, "path", { class: "chart-line", d: path }));
    for (const point of layout.points) {
      svg.append(
        svgElement(doc, "circle", {
          class: "chart-dot",
          cx: point.x,
          cy: point.y,
          r: 3.5,
        }),
      );
    }
    return;
  }
  for (const point of layout.points) {
    svg.append(
      svgElement(doc, "rect", {
        class: "chart-bar",
        x: point.barX,
        y: point.barY,
        width: point.barWidth,
        height: Math.max(1, point.barHeight),
        rx: 3,
      }),
    );
  }
}

function drawAxis(doc: Document, svg: SVGElement, layout: ChartLayout): void {
  for (const tick of layout.ticks) {
    svg.append(
      svgElement(doc, "line", {
        class: tick.label === "0" ? "chart-zero" : "chart-grid",
        x1: layout.plotLeft,
        x2: layout.width,
        y1: tick.y,
        y2: tick.y,
      }),
      svgText(doc, tick.label, {
        class: "chart-axis",
        x: layout.plotLeft - 8,
        y: tick.y + 4,
        "text-anchor": "end",
      }),
    );
  }
}

function drawLabels(
  doc: Document,
  svg: SVGElement,
  spec: ChartSpec,
  layout: ChartLayout,
): void {
  for (const point of layout.points) {
    if (layout.showValues) {
      const below = spec.type === "bar" && point.y > layout.baselineY;
      svg.append(
        svgText(doc, point.value, {
          class: "chart-value",
          x: point.x,
          y: below ? point.y + 15 : point.y - 7,
          "text-anchor": "middle",
        }),
      );
    }
    point.lines.forEach((line, lineIndex) => {
      svg.append(
        svgText(doc, line, {
          class: "chart-axis",
          x: point.x,
          y: layout.labelY + lineIndex * 14,
          "text-anchor": "middle",
        }),
      );
    });
  }
}

function drawSvg(
  doc: Document,
  spec: ChartSpec,
  layout: ChartLayout,
): SVGElement {
  const svg = svgElement(doc, "svg", {
    class: "chart-svg",
    viewBox: `0 0 ${layout.width} ${layout.height}`,
    width: layout.width,
    height: layout.height,
    role: "img",
    "aria-label": spec.title === "" ? "Chart" : spec.title,
  });
  drawAxis(doc, svg, layout);
  drawMarks(doc, svg, spec, layout);
  drawLabels(doc, svg, spec, layout);
  return svg;
}

function dataList(
  doc: Document,
  spec: ChartSpec,
  streaming: boolean,
): HTMLDetailsElement {
  const details = doc.createElement("details");
  details.className = "chart-data";
  const summary = doc.createElement("summary");
  summary.textContent = "View data";
  const list = doc.createElement("dl");
  for (const point of shownPoints(spec, streaming)) {
    const term = doc.createElement("dt");
    term.textContent = point.label;
    const value = doc.createElement("dd");
    value.textContent = formatValue(point.value, spec.unit);
    list.append(term, value);
  }
  details.append(summary, list);
  return details;
}

export function createChart(
  doc: Document,
  initialSpec: ChartSpec,
  initialStreaming: boolean,
): ChartElement {
  const figure = doc.createElement("figure");
  figure.className = "chart";
  const caption = doc.createElement("figcaption");
  const canvas = doc.createElement("div");
  canvas.className = "chart-canvas";
  const data = doc.createElement("div");
  figure.append(caption, canvas, data);
  let spec = initialSpec;
  let streaming = initialStreaming;
  let width = 0;
  const render = (): void => {
    caption.textContent = spec.title;
    caption.hidden = spec.title === "";
    const layout = layoutChart(spec, width || 640, streaming);
    canvas.replaceChildren(drawSvg(doc, spec, layout));
    const open = data.querySelector("details")?.open ?? false;
    const list = dataList(doc, spec, streaming);
    list.open = open;
    data.replaceChildren(list);
  };
  const observer =
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver((entries) => {
          const next = Math.floor(entries[0]?.contentRect.width ?? 0);
          if (next > 0 && next !== width) {
            width = next;
            render();
          }
        });
  observer?.observe(canvas);
  render();
  return {
    dom: figure,
    update(nextSpec, nextStreaming) {
      spec = nextSpec;
      streaming = nextStreaming;
      render();
    },
    destroy() {
      observer?.disconnect();
    },
  };
}

function specOf(node: Node): ChartSpec | null {
  const parsed = chartSpecSchema.safeParse(node.attrs.spec);
  return parsed.success ? parsed.data : null;
}

export function chartNodeView(node: Node, doc: Document): NodeView {
  const spec = specOf(node);
  if (spec === null) {
    const empty = doc.createElement("div");
    empty.className = "chart chart-empty";
    empty.textContent = "This chart has no valid data";
    return { dom: empty };
  }
  const chart = createChart(doc, spec, false);
  return {
    dom: chart.dom,
    update(next) {
      if (next.type !== node.type) return false;
      const nextSpec = specOf(next);
      if (nextSpec === null) return false;
      chart.update(nextSpec, false);
      return true;
    },
    stopEvent: (event) =>
      event.target instanceof Element &&
      event.target.closest(".chart-data") !== null,
    ignoreMutation: () => true,
    destroy: () => {
      chart.destroy();
    },
  };
}
