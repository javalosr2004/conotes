import type { Renderer } from "../../renderers/drawing";
import { createChart } from "./chartView";
import type { ChartElement } from "./chartView";
import { partialChartSpec } from "./partialChart";

export const chartRenderer: Renderer = {
  language: "chart",
  name: "Chart",
  create(doc) {
    const element = doc.createElement("div");
    let chart: ChartElement | null = null;
    return {
      element,
      show(source, animate) {
        const spec = partialChartSpec(source);
        if (spec === null) return "This chart needs a type and some data.";
        if (chart === null) {
          chart = createChart(doc, spec);
          element.replaceChildren(chart.dom);
        } else {
          chart.update(spec, animate);
        }
        return null;
      },
      destroy() {
        chart?.destroy();
      },
    };
  },
};
