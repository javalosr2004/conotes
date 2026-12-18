import { addHover, swatch } from "./chartHover";
import { layoutChart } from "./chartLayout";
import type { ChartLayout } from "./chartLayout";
import { drawChart } from "./chartMarks";
import { readingsOf } from "./chartReadings";
import type { Readings } from "./chartReadings";
import { colorSlot } from "./chartSpec";
import type { Chart } from "./chartSpec";
import { easeOut, tweenLayout } from "./chartTween";

export interface ChartElement {
  dom: HTMLElement;
  update(chart: Chart, glide: boolean): void;
  destroy(): void;
}

const glideMs = 450;

function prefersStill(doc: Document): boolean {
  return (
    doc.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches ??
    true
  );
}

function textElement(doc: Document, tag: string, text: string): HTMLElement {
  const element = doc.createElement(tag);
  element.textContent = text;
  return element;
}

function dataTable(
  doc: Document,
  chart: Chart,
  readings: Readings,
): HTMLElement {
  const table = doc.createElement("table");
  const head = doc.createElement("tr");
  const body = doc.createElement("tbody");
  for (const name of [
    chart.xTitle,
    ...readings.columns.map((column) => column.name),
  ]) {
    head.append(textElement(doc, "th", name));
  }
  for (const row of readings.rows) {
    const line = doc.createElement("tr");
    line.append(textElement(doc, "th", row.label));
    for (const value of row.values) {
      line.append(textElement(doc, "td", value ?? ""));
    }
    body.append(line);
  }
  const top = doc.createElement("thead");
  top.append(head);
  table.append(top, body);
  return table;
}

export function createChart(doc: Document, first: Chart): ChartElement {
  const figure = doc.createElement("figure");
  figure.className = "chart";
  const caption = doc.createElement("figcaption");
  const legend = doc.createElement("div");
  legend.className = "chart-legend";
  const yTitle = doc.createElement("div");
  const xTitle = doc.createElement("div");
  yTitle.className = "chart-axis-title";
  xTitle.className = "chart-axis-title is-x";
  const canvas = doc.createElement("div");
  canvas.className = "chart-canvas";
  const data = doc.createElement("details");
  data.className = "chart-data";
  data.append(textElement(doc, "summary", "View data"));
  figure.append(caption, legend, yTitle, canvas, xTitle, data);
  const window = doc.defaultView;
  let chart = first;
  let readings = readingsOf(chart);
  let width = 0;
  let shown: ChartLayout | null = null;
  let drawn: SVGElement | null = null;
  let frame = 0;
  const hover = addHover(canvas, () => ({ layout: shown, readings }));
  const draw = (layout: ChartLayout): void => {
    const svg = drawChart(doc, layout, chart.title);
    if (drawn === null) canvas.prepend(svg);
    else drawn.replaceWith(svg);
    drawn = svg;
    shown = layout;
  };
  const describe = (): void => {
    for (const [element, text] of [
      [caption, chart.title],
      [yTitle, chart.yTitle],
      [xTitle, chart.xTitle],
    ] as const) {
      element.textContent = text;
      element.hidden = text === "";
    }
    legend.hidden = chart.names.length < 2;
    legend.replaceChildren(
      ...chart.names.map((name) => {
        const item = textElement(doc, "span", name);
        item.prepend(swatch(doc, colorSlot(chart, name)));
        return item;
      }),
    );
    data.querySelector("table")?.remove();
    data.append(dataTable(doc, chart, readings));
  };
  const render = (glide: boolean): void => {
    const target = layoutChart(chart, width || 640);
    window?.cancelAnimationFrame(frame);
    hover.clear();
    const from = shown;
    if (!glide || from === null || window === null || prefersStill(doc)) {
      draw(target);
      return;
    }
    const start = window.performance.now();
    const step = (now: number): void => {
      const k = Math.min(1, Math.max(0, (now - start) / glideMs));
      draw(k === 1 ? target : tweenLayout(from, target, easeOut(k)));
      if (k < 1) frame = window.requestAnimationFrame(step);
    };
    frame = window.requestAnimationFrame(step);
  };
  const observer =
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver((entries) => {
          const next = Math.floor(entries[0]?.contentRect.width ?? 0);
          if (next > 0 && next !== width) {
            width = next;
            render(false);
          }
        });
  observer?.observe(canvas);
  describe();
  render(false);
  return {
    dom: figure,
    update(next, glide) {
      chart = next;
      readings = readingsOf(chart);
      describe();
      render(glide);
    },
    destroy() {
      window?.cancelAnimationFrame(frame);
      observer?.disconnect();
    },
  };
}
