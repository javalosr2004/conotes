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
import { hashText } from "../watch/folderState";
import { TurnRun } from "./turnRun";

const links = { skip: process.platform === "win32" };

async function turnBesideSecrets(mirrored?: string) {
  const reports: RuntimeToServerMessage[] = [];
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
      reports.push(message);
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
    mirrorHash: mirrored === undefined ? undefined : () => hashText(mirrored),
    addFile: (path) => Promise.resolve(path),
    settled: () => Promise.resolve(),
    runtimeWrote: () => ({
      version: null,
      ...(mirrored === undefined ? {} : { before: mirrored }),
    }),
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
  return { workspace, place, secrets, run, untouched, reports };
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

test("ACP uses what the agent read as the merge base and leaves unreported disk edits alone", async () => {
  const newer = "Typed by Sam\n\nPlan\n";
  const { workspace, run, reports } = await turnBesideSecrets(newer);
  const path = join(workspace, "Plan.md");
  const agent = run.handler();
  await writeFile(path, "Plan\n");
  const read = await agent.readFile(path);
  await writeFile(path, newer);
  await agent.writeFile(path, read + "New line\n");
  const report = reports[0];
  assert.equal(report?.type, "file.changed");
  assert.equal(report.before, read);
  assert.equal(report.baseSha256, hashText(read));
  await writeFile(path, "An external edit\n");
  await assert.rejects(
    agent.writeFile(path, "Replacement\n"),
    /changed on disk/,
  );
  assert.equal(await readFile(path, "utf8"), "An external edit\n");
  assert.equal(reports.length, 1);
});
