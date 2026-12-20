import type { TopLevelSpec } from "vega-lite";
import type { Loader } from "./vegaLibrary";

const seriesCount = 8;

const refuse = (): Promise<never> =>
  Promise.reject(new Error("Charts don't load anything from a link."));
const noLoading: Loader = {
  load: refuse,
  sanitize: () => Promise.resolve({ href: "" }),
  http: refuse,
  file: refuse,
};

function configFrom(doc: Document, width: number): object {
  const style = doc.defaultView?.getComputedStyle(doc.documentElement);
  const token = (name: string): string =>
    style?.getPropertyValue(name).trim() ?? "";
  const series = Array.from({ length: seriesCount }, (_, index) =>
    token(`--series-${String(index + 1)}`),
  );
  const ramp = [
    token("--ramp-start"),
    token("--series-1"),
    token("--ramp-end"),
  ];
  const tint = token("--strong");
  const tints = series.map(
    (color) => `color-mix(in oklab, ${color}, ${tint} 50%)`,
  );
  const text = {
    labelColor: token("--muted"),
    titleColor: token("--muted"),
    labelFontSize: 11.5,
    titleFontSize: 11.5,
    titleFontWeight: 400,
  };
  return {
    background: "transparent",
    font: token("--sans"),
    view: {
      stroke: null,
      continuousWidth: width,
      discreteWidth: width,
      continuousHeight: 220,
      discreteHeight: 220,
    },
    title: {
      anchor: "start",
      color: token("--ink"),
      fontSize: 14,
      fontWeight: 500,
      offset: 14,
    },
    axis: {
      ...text,
      domainColor: token("--edge"),
      gridColor: token("--line"),
      ticks: false,
      labelPadding: 8,
    },
    axisX: { labelAngle: 0, labelOverlap: true },
    legend: text,
    header: text,
    mark: { color: series[0] },
    line: { strokeWidth: 2 },
    bar: { cornerRadiusEnd: 4 },
    arc: { stroke: token("--paper"), strokeWidth: 2 },
    rule: { color: token("--soft") },
    text: { color: token("--soft") },
    range: {
      category: [...series, ...tints],
      ramp,
      heatmap: ramp,
      ordinal: ramp,
    },
  };
}

const severalViews = ["facet", "repeat", "concat", "hconcat", "vconcat"];

const isVegaLite = (spec: object): spec is TopLevelSpec =>
  ["mark", "layer", ...severalViews].some((key) => key in spec);

export async function vegaSvg(
  doc: Document,
  spec: object,
  containerWidth: number,
): Promise<string> {
  const vega = await import("./vegaLibrary");
  const several =
    severalViews.some((key) => key in spec) ||
    ("encoding" in spec &&
      /"(?:facet|row|column)":/.test(JSON.stringify(spec.encoding)));
  const width = Math.max(160, Math.floor(containerWidth));
  const problems: string[] = [];
  const logger = vega.logger(vega.None);
  logger.error = (...details) => {
    problems.push(details.map(String).join(" "));
    return logger;
  };
  const whole = {
    ...(several ? {} : { autosize: { type: "fit", contains: "padding" } }),
    ...spec,
  };
  if (!isVegaLite(whole)) throw new Error("This chart needs a mark.");
  const { spec: compiled } = vega.compile(whole, {
    config: configFrom(doc, several ? Math.floor(width / 3) : width),
    logger,
  });
  const view = new vega.View(vega.parse(compiled, undefined, { ast: true }), {
    renderer: "none",
    loader: noLoading,
    expr: vega.expressionInterpreter,
    logger,
  });
  try {
    const svg = await view.toSVG();
    if (problems[0] !== undefined) throw new Error(problems[0]);
    const natural = /\swidth="([\d.]+)"/.exec(svg)?.[1] ?? String(width);
    return svg.replace("<svg ", `<svg style="max-width:${natural}px" `);
  } finally {
    view.finalize();
  }
}
