import type { Renderer } from "../../renderers/drawing";
import { latestOnly } from "../../renderers/latestOnly";
import { createNativeSvg } from "../svg/nativeSvg";
import { createChart } from "./chartView";
import type { ChartElement } from "./chartView";
import { readPartialChart } from "./partialChart";
import { vegaSvg } from "./vegaChart";

const framePadding = 38;

export const chartRenderer: Renderer = {
  languages: ["chart", "vega-lite"],
  create(doc) {
    const element = doc.createElement("div");
    const framed = doc.createElement("figure");
    framed.className = "chart";
    const beyond = createNativeSvg(doc);
    framed.append(beyond.element);
    let chart: ChartElement | null = null;
    let native = false;
    const showBeyond = latestOnly(async (source, animate) => {
      const reading = readPartialChart(source);
      if (!("beyond" in reading)) return null;
      const width = (element.clientWidth || 640) - framePadding;
      const svg = await vegaSvg(doc, reading.beyond, width);
      if (native) return null;
      if (!beyond.show(svg, animate)) return "This chart could not be drawn.";
      if (framed.parentNode === null) element.replaceChildren(framed);
      return null;
    });
    return {
      element,
      show(source, animate) {
        const reading = readPartialChart(source);
        if ("problem" in reading) return reading.problem;
        native = "chart" in reading;
        if ("beyond" in reading) return showBeyond(source, animate);
        if (chart === null) chart = createChart(doc, reading.chart);
        else chart.update(reading.chart, animate);
        if (chart.dom.parentNode === null) element.replaceChildren(chart.dom);
        return null;
      },
      destroy() {
        chart?.destroy();
      },
    };
  },
};
