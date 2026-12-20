import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { colorTokens, themeSchema } from "./theme";

function luminance(hex: string): number {
  function channel(position: number): number {
    const n = Number.parseInt(hex.slice(position, position + 2), 16) / 255;
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  }
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

const css = readFileSync(new URL("../tokens.css", import.meta.url), "utf8");
for (const scheme of ["dark", "light"]) {
  test(
    scheme + " text, controls and chart series have sufficient contrast",
    () => {
      const block = css
        .split("}")
        .find((rule) => rule.includes("color-scheme: " + scheme));
      assert.ok(block);
      const colors = new Map<string, number>();
      for (const [, key, value] of block.matchAll(
        /--([\w-]+): (#[0-9a-f]{6});/g,
      )) {
        if (key && value) colors.set(key, luminance(value));
      }
      for (const key of colorTokens) assert.ok(colors.has(key.slice(2)), key);
      function contrast(a: string, b: string, min: number): void {
        const x = colors.get(a);
        const y = colors.get(b);
        assert.ok(x !== undefined && y !== undefined);
        const ratio = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
        assert.ok(ratio >= min, `${a} on ${b}: ${ratio.toFixed(2)}`);
      }
      for (const bg of ["paper", "shell"]) {
        for (const text of [
          "ink",
          "soft",
          "muted",
          "accent",
          "agent",
          "danger",
          "good",
        ])
          contrast(text, bg, 4.5);
        contrast("edge", bg, 3);
        for (let i = 1; i <= 8; i++) contrast("series-" + String(i), bg, 3);
      }
      for (const bg of ["hover", "pressed"]) contrast("ink", bg, 4.5);
      contrast("danger", "danger-hover", 4.5);
    },
  );
}

test("theme files reject unknown keys and unsafe CSS at the offending entry", () => {
  for (const [key, value] of Object.entries({
    "--pulse-time": "1s",
    "--paper": "url(x)",
    "--mono": "serif; color:red",
    "--sans": "var(--other)",
    "--ink": "red}body{",
    "--accent": "var(--x)",
    "--serif": "url(foo)",
  })) {
    const result = themeSchema.safeParse({
      name: "Test",
      base: "dark",
      tokens: { [key]: value },
    });
    assert.ok(!result.success);
    assert.ok(result.error.message.includes(key));
  }
});
