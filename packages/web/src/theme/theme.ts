import { z } from "zod";
import { createStore } from "../state/store";

export const colorTokens = [
  "--paper",
  "--shell",
  "--ink",
  "--soft",
  "--muted",
  "--edge",
  "--bar",
  "--line",
  "--hover",
  "--pressed",
  "--accent",
  "--agent",
  "--danger",
  "--danger-edge",
  "--danger-hover",
  "--good",
  "--series-1",
  "--series-2",
  "--series-3",
  "--series-4",
  "--series-5",
  "--series-6",
  "--series-7",
  "--series-8",
  "--strong",
  "--inverse",
  "--shadow",
  "--note",
  "--tip",
  "--important",
  "--warning",
  "--caution",
  "--ramp-start",
  "--ramp-end",
] as const;
export const fontTokens = ["--sans", "--serif", "--mono"] as const;
const names = [...colorTokens, ...fontTokens] as const;
const color = z
  .string()
  .trim()
  .max(256)
  .refine(
    (value) =>
      /^[\w#().,%+ /-]+$/.test(value) &&
      !/\b(?:var|env|attr|url|paint|light-dark)\s*\(|^(?:inherit|unset|initial|revert|revert-layer|currentcolor)$/i.test(
        value,
      ) &&
      CSS.supports("color", value),
    "Expected a CSS color.",
  );
const family =
  /^(?:"[\p{L}\p{N} ._-]+"|'[\p{L}\p{N} ._-]+'|[\p{L}_-][\p{L}\p{N}_ -]*)$/u;
const font = z
  .string()
  .trim()
  .max(256)
  .refine(
    (value) =>
      value
        .split(",")
        .every(
          (part) =>
            family.test(part.trim()) &&
            !/^(?:inherit|unset|initial|revert|revert-layer)$/i.test(
              part.trim(),
            ),
        ) && CSS.supports("font-family", value),
    "Expected a list of font families.",
  );
export const themeSchema = z.strictObject({
  name: z.string().trim().min(1).max(60),
  base: z.enum(["light", "dark"]),
  tokens: z.strictObject(
    Object.fromEntries(
      names.map((name) => [
        name,
        (colorTokens.some((key) => key === name) ? color : font).optional(),
      ]),
    ),
  ),
});
type Theme = z.infer<typeof themeSchema>;
const preference = z.strictObject({
  choice: z.enum(["dark", "light", "system", "custom"]),
  custom: themeSchema.nullable(),
});
export type Preference = z.infer<typeof preference>;
const storageKey = "conotes.theme";
export const selectedTheme = createStore<Preference>({
  choice: "dark",
  custom: null,
});

function readPreference(): Preference {
  try {
    return preference.parse(
      JSON.parse(localStorage.getItem(storageKey) ?? "null"),
    );
  } catch {
    return { choice: "dark", custom: null };
  }
}

export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  root.dataset.theme = theme.base;
  root.style.removeProperty("background-color");
  for (const name of names) {
    const value = theme.tokens[name];
    if (value === undefined) root.style.removeProperty(name);
    else root.style.setProperty(name, value);
  }
  document
    .querySelector('meta[name="color-scheme"]')
    ?.setAttribute("content", theme.base);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute(
      "content",
      getComputedStyle(root).getPropertyValue("--paper").trim(),
    );
  document.dispatchEvent(new Event("conotes-theme", { bubbles: true }));
}

function render(): void {
  const { choice, custom } = selectedTheme.get();
  if (choice === "custom" && custom !== null) {
    applyTheme(custom);
    return;
  }
  const light =
    choice === "light" ||
    (choice === "system" &&
      matchMedia("(prefers-color-scheme: light)").matches);
  applyTheme({ name: choice, base: light ? "light" : "dark", tokens: {} });
}

export function chooseTheme(next: Preference): boolean {
  selectedTheme.update(() => next);
  render();
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

export function startTheme(): void {
  const restore = (): void => {
    selectedTheme.update(readPreference);
    render();
  };
  restore();
  matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
    if (selectedTheme.get().choice === "system") render();
  });
  window.addEventListener("storage", (event) => {
    if (event.key === storageKey || event.key === null) restore();
  });
}

export function followTheme(frame: HTMLIFrameElement): () => void {
  const doc = frame.ownerDocument;
  const send = (): void => {
    const root = doc.documentElement;
    const style = getComputedStyle(root);
    const tokens = Object.fromEntries(
      names.map((name) => [name, style.getPropertyValue(name)]),
    );
    frame.contentWindow?.postMessage(
      { conotesTheme: root.dataset.theme, tokens },
      "*",
    );
  };
  frame.addEventListener("load", send);
  doc.defaultView?.addEventListener("conotes-theme", send);
  return () => {
    frame.removeEventListener("load", send);
    doc.defaultView?.removeEventListener("conotes-theme", send);
  };
}
