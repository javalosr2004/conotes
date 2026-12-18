import type { ChartLayout } from "./chartLayout";
import type { Readings } from "./chartReadings";

export interface ChartHover {
  clear(): void;
}

export function swatch(doc: Document, slot: number): HTMLElement {
  const mark = doc.createElement("span");
  mark.className = `chart-swatch slot-${String(slot)}`;
  return mark;
}

export function addHover(
  canvas: HTMLElement,
  current: () => { layout: ChartLayout | null; readings: Readings },
): ChartHover {
  const doc = canvas.ownerDocument;
  const guide = doc.createElement("div");
  guide.className = "chart-guide";
  const tip = doc.createElement("div");
  tip.className = "chart-tip";
  tip.setAttribute("aria-hidden", "true");
  const clear = (): void => {
    guide.remove();
    tip.remove();
  };
  const show = (pointerX: number): void => {
    const { layout, readings } = current();
    if (layout === null) return;
    let nearest = layout.columns[0];
    for (const column of layout.columns) {
      if (
        nearest === undefined ||
        Math.abs(column.x - pointerX) < Math.abs(nearest.x - pointerX)
      ) {
        nearest = column;
      }
    }
    const row = readings.rows.find((item) => item.key === nearest?.key);
    if (nearest === undefined || row === undefined) {
      clear();
      return;
    }
    const heading = doc.createElement("strong");
    heading.textContent = row.label;
    tip.replaceChildren(heading);
    readings.columns.forEach((column, at) => {
      const value = row.values[at];
      if (value == null) return;
      const line = doc.createElement("span");
      const text =
        readings.columns.length > 1 ? `${column.name}  ${value}` : value;
      line.append(swatch(doc, column.slot), text);
      tip.append(line);
    });
    guide.style.left = `${String(nearest.x)}px`;
    guide.style.top = `${String(layout.plotTop)}px`;
    guide.style.height = `${String(layout.plotBottom - layout.plotTop)}px`;
    canvas.append(guide, tip);
    const left =
      nearest.x + 12 + tip.offsetWidth > layout.width
        ? nearest.x - 12 - tip.offsetWidth
        : nearest.x + 12;
    tip.style.left = `${String(Math.max(0, left))}px`;
  };
  canvas.addEventListener("pointermove", (event) => {
    show(event.clientX - canvas.getBoundingClientRect().left);
  });
  canvas.addEventListener("pointerleave", clear);
  return { clear };
}
