import { join } from "node:path";
import { defineConfig } from "@playwright/test";

const evidence =
  process.env.CONOTES_EVIDENCE ??
  join(import.meta.dirname, "..", ".verify", "manual");

export default defineConfig({
  testDir: "journeys",
  outputDir: join(evidence, "results"),
  snapshotPathTemplate: "{testDir}/../baselines/{arg}-{platform}{ext}",
  fullyParallel: true,
  forbidOnly: process.env.CI !== undefined,
  reporter: [
    ["list"],
    ["html", { outputFolder: join(evidence, "report"), open: "never" }],
  ],
  use: {
    browserName: "chromium",
    colorScheme: "dark",
    locale: "en-US",
    timezoneId: "UTC",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "local", grepInvert: /@team/ },
    { name: "team", grep: /@team/ },
  ],
});
