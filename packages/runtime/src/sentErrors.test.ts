import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { z } from "zod";
import { readJsonFile } from "./settings/jsonFile";
import { errorText, Explained } from "./sentErrors";
import { temporaryFolder } from "./testing/runtimeHarness";

const kept = "This computer could not read or write one of its files";

test("errors that carry local paths or file contents stay on this computer", async () => {
  const folder = await temporaryFolder("conotes-errors-");
  const missing = await readFile(join(folder, "secret.txt")).catch(
    (error: unknown) => error,
  );
  assert.equal(errorText(missing), kept);
  const broken = join(folder, "broken.json");
  await writeFile(broken, '{"path":"/Users/ana/clients"} oops');
  const unreadable = await readJsonFile(broken, z.object({})).catch(
    (error: unknown) => error,
  );
  assert.equal(errorText(unreadable), kept);
  assert.equal(errorText(new Error("wrapped", { cause: missing })), kept);
});

test("messages written for people and agents' own errors are sent as they are", () => {
  assert.equal(
    errorText(new Explained("The folder “app” is gone.")),
    "The folder “app” is gone.",
  );
  assert.equal(errorText(new Error("Rate limited")), "Rate limited");
  assert.equal(errorText("odd"), "The agent stopped unexpectedly");
});
