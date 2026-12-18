import type { Mermaid } from "mermaid";
import type { Renderer } from "../../renderers/drawing";
import { latestOnly, problemFrom } from "../../renderers/latestOnly";
import { createNativeSvg } from "../svg/nativeSvg";

const lockedSettings = [
  "secure",
  "securityLevel",
  "startOnLoad",
  "maxTextSize",
  "maxEdges",
  "suppressErrorRendering",
  "htmlLabels",
  "themeCSS",
  "fontFamily",
  "altFontFamily",
];
const seriesCount = 8;
const smallestScale = 0.5;

async function loadMermaid(doc: Document): Promise<Mermaid> {
  const { default: mermaid } = await import("mermaid");
  const style = doc.defaultView?.getComputedStyle(doc.documentElement);
  const token = (name: string): string =>
    style?.getPropertyValue(name).trim() ?? "";
  const series: Record<string, string> = {};
  for (let index = 0; index < seriesCount; index += 1) {
    const color = token(`--series-${String(index + 1)}`);
    series[`pie${String(index + 1)}`] = color;
    series[`cScale${String(index)}`] = color;
    series[`git${String(index)}`] = color;
  }
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    secure: lockedSettings,
    look: "classic",
    sequence: { actorFontSize: 14, messageFontSize: 14, noteFontSize: 14 },
    gantt: { useWidth: 720, fontSize: 12, sectionFontSize: 12 },
    suppressErrorRendering: true,
    htmlLabels: false,
    fontFamily: token("--sans"),
    theme: "base",
    themeCSS: ".statediagram-state .label { text-anchor: middle }",
    themeVariables: {
      darkMode: style?.colorScheme !== "light",
      background: token("--paper"),
      primaryColor: token("--shell"),
      primaryTextColor: token("--ink"),
      primaryBorderColor: token("--edge"),
      secondaryColor: token("--hover"),
      tertiaryColor: token("--paper"),
      lineColor: token("--muted"),
      textColor: token("--soft"),
      edgeLabelBackground: token("--paper"),
      noteBkgColor: token("--hover"),
      noteTextColor: token("--ink"),
      noteBorderColor: token("--bar"),
      activationBkgColor: token("--pressed"),
      pieStrokeColor: token("--paper"),
      pieOuterStrokeColor: token("--paper"),
      pieOpacity: "1",
      pieTitleTextSize: "15px",
      pieSectionTextColor: token("--ink"),
      fontSize: "14px",
      ...series,
    },
  });
  return mermaid;
}

function readable(svg: string): string {
  const centred = svg.replace(
    /(class="node +statediagram-state"(?:(?!class="label").)*class="label"[^>]*translate\()-[\d.]+/gs,
    (_whole, before: string) => `${before}0`,
  );
  return centred.replace(
    /max-width: ([\d.]+)px;/,
    (whole, width: string) =>
      `${whole} min-width: ${String(Math.round(Number(width) * smallestScale))}px;`,
  );
}

const throughLastLine = (source: string): string =>
  source.slice(0, Math.max(0, source.trimEnd().lastIndexOf("\n")));

export const mermaidRenderer: Renderer = {
  languages: ["mermaid"],
  create(doc) {
    const id = `mermaid-${Math.random().toString(36).slice(2)}`;
    const drawing = createNativeSvg(doc);
    drawing.element.style.overflowX = "auto";
    return {
      element: drawing.element,
      show: latestOnly(async (source, animate) => {
        const mermaid = await loadMermaid(doc);
        const draw = async (text: string): Promise<void> => {
          const { svg } = await mermaid.render(id, text);
          if (!drawing.show(readable(svg), animate))
            throw new Error("Nothing to draw.");
        };
        try {
          await draw(source);
          return null;
        } catch (error) {
          await draw(throughLastLine(source)).catch(() => undefined);
          return problemFrom(error);
        }
      }),
      destroy: () => undefined,
    };
  },
};
