import { readFileSync } from "node:fs";
import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import type { Plugin } from "vite";

function bundledPackages(): Plugin {
  return {
    name: "bundled-packages",
    apply: "build",
    generateBundle(_options, bundle) {
      const files = Object.values(bundle).flatMap((output) =>
        output.type === "chunk"
          ? output.moduleIds
          : output.originalFileNames.map((name) => `${process.cwd()}/${name}`),
      );
      const packages = [
        ...new Set(files.filter((file) => file.includes("/node_modules/"))),
      ];
      this.emitFile({
        type: "asset",
        fileName: ".bundled-packages.json",
        source: JSON.stringify(packages),
      });
    },
  };
}

function pluginGuide(): string {
  const read = (...path: string[]): string =>
    readFileSync(join(import.meta.dirname, ...path), "utf8").trim();
  const example = ["manifest.json", "main.js", "styles.css"].map(
    (name) =>
      `=== ${name}\n${read("..", "..", "examples", "plugins", "checklist", name)}`,
  );
  return [
    read("pluginGuide.txt"),
    "The whole API, as TypeScript. Write JavaScript.",
    read("src", "app", "api.ts"),
    "A complete plugin: a checklist block and due dates in text",
    ...example,
  ].join("\n\n");
}

function pluginGuideFile(): Plugin {
  return {
    name: "plugin-guide",
    apply: "build",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "plugin-guide.txt",
        source: pluginGuide(),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), bundledPackages(), pluginGuideFile()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    chunkSizeWarningLimit: 1600,
    rolldownOptions: {
      input: { index: "index.html", "mini-app": "src/miniApp.css" },
      output: {
        assetFileNames: ({ names }) =>
          names.includes("mini-app.css")
            ? "mini-app.css"
            : "assets/[name]-[hash][extname]",
      },
    },
  },
});
