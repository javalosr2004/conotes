import type { Renderer } from "../../renderers/drawing";
import { createChart } from "./chartView";
import type { ChartElement } from "./chartView";
import { readPartialChart } from "./partialChart";

export const chartRenderer: Renderer = {
  language: "chart",
  name: "Chart",
  create(doc) {
    const element = doc.createElement("div");
    let chart: ChartElement | null = null;
    return {
      element,
      show(source, animate) {
        const reading = readPartialChart(source);
        if ("problem" in reading) return reading.problem;
        if (chart === null) {
          chart = createChart(doc, reading.chart);
          element.replaceChildren(chart.dom);
        } else {
          chart.update(reading.chart, animate);
        }
        return null;
      },
      destroy() {
        chart?.destroy();
      },
    };
  },
};
