import assert from "node:assert/strict";
import {
  mkdir,
  readFile,
  realpath,
  symlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { temporaryFolder } from "../testing/runtimeHarness";
import { rootOf } from "./pathRoots";
import { TurnRun } from "./turnRun";

async function computer() {
  const home = await realpath(await temporaryFolder("conotes-roots-"));
  const workspace = join(home, "CoNotes", "Notes");
  const app = join(home, "code", "app");
  await mkdir(workspace, { recursive: true });
  await mkdir(app, { recursive: true });
  await mkdir(join(home, ".conotes"));
  await writeFile(join(home, ".conotes", "runtime.json"), "{}\n");
  await mkdir(join(home, ".ssh"));
  await writeFile(join(home, ".ssh", "id_ed25519"), "PRIVATE KEY\n");
  await writeFile(join(app, "main.ts"), "app\n");
  return {
    home,
    workspace,
    app,
    settings: join(home, ".conotes", "runtime.json"),
  };
}

function turn(
  home: string,
  workspace: string,
  places: string[],
  confined = false,
) {
  return new TurnRun("c1", "t1", {
    folder: workspace,
    mirror: undefined,
    confined,
    places,
    conotes: join(home, ".conotes"),
    send: () => undefined,
    permissionDefault: () => "allow-workspace-changes",
    addFile: (path) => Promise.resolve(path),
    settled: () => Promise.resolve(),
    runtimeWrote: () => ({ version: null }),
    writing: (work) => work(),
    notes: [],
  });
}

async function autoAllowed(
  run: TurnRun,
  locations: { path: string }[],
): Promise<boolean> {
  run.cancel();
  const answer = await run.permission({
    sessionId: "s",
    toolCall: { toolCallId: "call", title: "Edit", kind: "edit", locations },
    options: [
      { optionId: "allow", name: "Allow", kind: "allow_once" },
      { optionId: "reject", name: "Reject", kind: "reject_once" },
    ],
  });
  return answer.outcome.outcome === "selected";
}

test("an ACP read or write with .. inside a place never leaves the place", async () => {
  const { home, workspace, app, settings } = await computer();
  const run = turn(home, workspace, [app]);
  await assert.rejects(
    run.handler().writeFile(`${app}/../../.conotes/runtime.json`, "{}"),
    /outside the workspace/,
  );
  await assert.rejects(
    run.handler().readFile(`${app}/../../.ssh/id_ed25519`),
    /outside the workspace/,
  );
  assert.equal(await readFile(settings, "utf8"), "{}\n");
  await run.handler().writeFile(join(app, "lib", "..", "main.ts"), "changed\n");
  assert.equal(await readFile(join(app, "main.ts"), "utf8"), "changed\n");
});

test("allowing workspace changes never covers ~/.conotes or hidden paths, whatever the places are", async () => {
  const { home, workspace, settings } = await computer();
  for (const places of [[home], ["/"], [join(home, ".conotes")]]) {
    const run = turn(home, workspace, places);
    assert.equal(
      await autoAllowed(run, [{ path: settings }]),
      false,
      places[0],
    );
    assert.equal(
      await autoAllowed(run, [{ path: join(home, ".ssh", "authorized_keys") }]),
      false,
    );
    assert.equal(
      await autoAllowed(run, [{ path: join(home, ".zshrc") }]),
      false,
    );
    await assert.rejects(
      run.handler().writeFile(settings, "{}"),
      /outside the workspace/,
    );
  }
  assert.equal(await readFile(settings, "utf8"), "{}\n");
  assert.equal(
    await autoAllowed(turn(home, workspace, [home]), [
      { path: join(home, "code", "app", "main.ts") },
    ]),
    true,
  );
});

test("a link inside a place or the workspace is followed before deciding", async () => {
  const { home, workspace, app, settings } = await computer();
  await symlink(home, join(app, "vendor"));
  await symlink(home, join(workspace, "Home"));
  const run = turn(home, workspace, [app]);
  for (const path of [
    join(app, "vendor", ".conotes", "runtime.json"),
    join(app, "vendor", "notes.txt"),
    join(workspace, "Home", "notes.txt"),
  ]) {
    assert.equal(await autoAllowed(run, [{ path }]), false, path);
    await assert.rejects(run.handler().writeFile(path, "through the link"));
  }
  assert.equal(await readFile(settings, "utf8"), "{}\n");
  await symlink(join(home, "missing.txt"), join(app, "dangling"));
  await assert.rejects(run.handler().writeFile(join(app, "dangling"), "x"));
  await assert.rejects(readFile(join(home, "missing.txt")));
});

test("repeated paths are counted once, and too many paths are asked about", async () => {
  const { home, workspace, app } = await computer();
  const run = turn(home, workspace, [app]);
  const repeated = Array.from({ length: 150 }, () => ({
    path: join(app, "main.ts"),
  }));
  assert.equal(await autoAllowed(run, repeated), true);
  assert.equal(
    await autoAllowed(run, [
      ...repeated,
      { path: join(home, ".ssh", "authorized_keys") },
    ]),
    false,
  );
  const many = Array.from({ length: 101 }, (_, i) => ({
    path: join(app, `f${String(i)}.ts`),
  }));
  assert.equal(await autoAllowed(run, many), false);
});

test("a confined turn ignores places", async () => {
  const { home, workspace, app } = await computer();
  const run = turn(home, workspace, [app], true);
  await assert.rejects(
    run.handler().readFile(join(app, "main.ts")),
    /outside your workspace/,
  );
});

test("rootOf matches the workspace first and never a place's .conotes", async () => {
  const { home, workspace } = await computer();
  const roots = { workspace, places: [home], conotes: join(home, ".conotes") };
  assert.equal((await rootOf(roots, join(workspace, "Plan.md")))?.place, false);
  assert.equal((await rootOf(roots, join(home, "code", "x")))?.place, true);
  assert.equal(
    await rootOf(roots, join(home, ".conotes", "places.json")),
    null,
  );
  assert.equal(
    await rootOf(roots, join(home, "CoNotes", "Other", ".conotes", "x")),
    null,
  );
  assert.equal(await rootOf(roots, "~/x"), null);
  assert.equal(await rootOf(roots, "relative/x"), null);
});

test("agents cannot write ~/.conotes/plugins or a team server data folder", async () => {
  const { home, workspace } = await computer();
  const teamData = join(home, "team-data");
  await mkdir(join(home, ".conotes", "plugins", "links"), { recursive: true });
  await mkdir(join(teamData, "plugins", "u1", "links"), { recursive: true });
  await mkdir(join(teamData, "workspaces"));
  await writeFile(join(teamData, "conotes.db"), "");
  const run = turn(home, workspace, [home, teamData]);
  await assert.rejects(
    run
      .handler()
      .writeFile(
        join(home, ".conotes", "plugins", "links", "plugin.json"),
        "{}",
      ),
    /outside the workspace/,
  );
  await assert.rejects(
    run
      .handler()
      .writeFile(join(teamData, "plugins", "u1", "links", "plugin.json"), "{}"),
    /outside the workspace/,
  );
  await assert.rejects(
    run.handler().writeFile(join(teamData, "conotes.db"), "bad"),
    /outside the workspace/,
  );
  const project = join(home, "project");
  await mkdir(project);
  await writeFile(join(project, "conotes.db"), "");
  await turn(home, workspace, [project])
    .handler()
    .writeFile(join(project, "notes.txt"), "kept");
  assert.equal(await readFile(join(project, "notes.txt"), "utf8"), "kept");
});
