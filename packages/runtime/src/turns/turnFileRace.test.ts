import assert from "node:assert/strict";
import {
  mkdir,
  readFile,
  readdir,
  realpath,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { whileSwapping } from "@conotes/disk";
import type { RuntimeToServerMessage } from "@conotes/protocol";
import { temporaryFolder } from "../testing/runtimeHarness";
import { TurnRun } from "./turnRun";

const links = { skip: process.platform === "win32" };

async function turnBesideSecrets() {
  const home = await realpath(await temporaryFolder("conotes-turn-race-"));
  const workspace = join(home, "CoNotes", "Notes");
  const place = join(home, "code", "app");
  const secrets = join(home, ".ssh");
  await mkdir(join(workspace, "Projects"), { recursive: true });
  await mkdir(join(place, "keys"), { recursive: true });
  await mkdir(secrets);
  await writeFile(join(place, "keys", "id_ed25519"), "inside\n");
  await writeFile(join(secrets, "id_ed25519"), "PRIVATE KEY\n");
  const run: TurnRun = new TurnRun("c1", "t1", {
    folder: workspace,
    mirror: undefined,
    confined: false,
    places: [place],
    conotes: join(home, ".conotes"),
    send: (message: RuntimeToServerMessage) => {
      if (message.type !== "file.changed") return;
      const { path, by } = message;
      if (by === undefined) return;
      queueMicrotask(() => {
        run.fileResult({
          v: 1,
          type: "file.result",
          path,
          by,
          result: { kind: "applied", version: 1 },
        });
      });
    },
    permissionDefault: () => "allow-workspace-changes",
    runtimeWrote: () => ({ version: null }),
    writing: (work) => work(),
    notes: [],
  });
  const untouched = async () => {
    assert.deepEqual(await readdir(secrets), ["id_ed25519"]);
    assert.equal(
      await readFile(join(secrets, "id_ed25519"), "utf8"),
      "PRIVATE KEY\n",
    );
  };
  return { workspace, place, secrets, run, untouched };
}

test(
  "ACP reads and writes racing a folder swap never land outside the place",
  links,
  async () => {
    const { place, secrets, run, untouched } = await turnBesideSecrets();
    const key = join(place, "keys", "id_ed25519");
    const leaks: string[] = [];
    await whileSwapping(join(place, "keys"), secrets, async () => {
      const read = await run.handler().readFile(key);
      if (read.includes("PRIVATE KEY")) leaks.push("read");
      await run.handler().writeFile(key, "attacker\n");
    });
    assert.deepEqual(leaks, []);
    await untouched();
  },
);

test(
  "ACP writes into new workspace folders racing a folder swap never make anything outside",
  links,
  async () => {
    const { workspace, secrets, run, untouched } = await turnBesideSecrets();
    const projects = join(workspace, "Projects");
    await whileSwapping(projects, secrets, () =>
      run
        .handler()
        .writeFile(join(projects, "New", "Deeper", "Plan.md"), "x\n"),
    );
    await untouched();
  },
);
