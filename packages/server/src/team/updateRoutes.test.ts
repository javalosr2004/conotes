import assert from "node:assert/strict";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import {
  joinedTab,
  member,
  signUpOwner,
  startTestTeam,
  teamspace,
} from "../testing/testTeam";
import type { TestTeam } from "../testing/testTeam";
import { updatePath } from "./updateRoutes";
import type { LatestRelease, ServerUpdates } from "./updateRoutes";

interface FakeUpdates {
  updates: ServerUpdates;
  installed: string[];
  restarts: () => number;
  looks: boolean[];
}

function fakeUpdates(latest: LatestRelease | Error): FakeUpdates {
  const installed: string[] = [];
  let restarts = 0;
  const looks: boolean[] = [];
  return {
    looks,
    installed,
    restarts: () => restarts,
    updates: {
      running: "0.2.0",
      latest: (fresh) => {
        looks.push(fresh);
        return latest instanceof Error
          ? Promise.reject(latest)
          : Promise.resolve(latest);
      },
      install: (version) => {
        if (version === "9.9.9") {
          return Promise.reject(new Error("No such release"));
        }
        installed.push(version);
        return Promise.resolve();
      },
      restart: () => {
        restarts += 1;
      },
    },
  };
}

const newer = { version: "0.3.0", needsImage: false, failed: false };

async function ownedTeam(
  updates?: ServerUpdates,
): Promise<{ team: TestTeam; cookie: string; workspaceId: string }> {
  const team = await startTestTeam(updates === undefined ? {} : { updates });
  const cookie = await signUpOwner(team);
  const workspaceId = await teamspace(team, cookie, { "Plan.md": "# Plan\n" });
  return { team, cookie, workspaceId };
}

async function eventually(check: () => boolean): Promise<void> {
  for (let tries = 0; tries < 100 && !check(); tries += 1) {
    await new Promise((done) => setTimeout(done, 10));
  }
  assert.ok(check());
}

test("only the server's owner sees its version and whether a newer one is out", async () => {
  const fake = fakeUpdates(newer);
  const { team, cookie, workspaceId } = await ownedTeam(fake.updates);
  assert.deepEqual((await team.call(updatePath, undefined, cookie)).body, {
    state: "available",
    running: "0.2.0",
    latest: "0.3.0",
  });
  await team.call(`${updatePath}?fresh`, undefined, cookie);
  assert.deepEqual(fake.looks, [false, true]);
  const ana = await joinedTab(team, cookie, workspaceId, "ana");
  const ben = await member(team, ana, "owner", {
    name: "Ben",
    email: "ben@example.com",
  });
  const seen = await fetch(`${team.url}${updatePath}`, {
    headers: { Cookie: ben.cookie },
  });
  assert.equal(await seen.text(), "null");
  const tried = await team.call(updatePath, { version: "0.3.0" }, ben.cookie);
  assert.equal(tried.status, 403);
  assert.deepEqual(fake.installed, []);
  assert.equal((await team.call(updatePath)).status, 401);
});

test("the state says when the newest release is this one, needs a new image, failed, or cannot be looked up", async () => {
  const cases: [LatestRelease | Error, unknown][] = [
    [
      { version: "0.2.0", needsImage: false, failed: false },
      { state: "current", running: "0.2.0" },
    ],
    [
      { ...newer, needsImage: true },
      { state: "needs-image", running: "0.2.0", latest: "0.3.0" },
    ],
    [
      { ...newer, failed: true },
      { state: "failed", running: "0.2.0", latest: "0.3.0" },
    ],
    [new Error("offline"), { state: "unknown", running: "0.2.0" }],
  ];
  for (const [latest, state] of cases) {
    const { team, cookie } = await ownedTeam(fakeUpdates(latest).updates);
    assert.deepEqual(
      (await team.call(updatePath, undefined, cookie)).body,
      state,
    );
  }
});

test("a server that cannot update itself tells nobody about updates", async () => {
  const { team, cookie } = await ownedTeam();
  const seen = await fetch(`${team.url}${updatePath}`, {
    headers: { Cookie: cookie },
  });
  assert.equal(await seen.text(), "null");
  const tried = await team.call(updatePath, { version: "0.3.0" }, cookie);
  assert.equal(tried.status, 404);
});

test("updating installs the release, backs up the data, answers, then restarts", async () => {
  const fake = fakeUpdates(newer);
  const { team, cookie, workspaceId } = await ownedTeam(fake.updates);
  const backups = join(team.data, "update-backups");
  await mkdir(join(backups, "2020-01-01T00-00-00.000Z-before-0.1.0"), {
    recursive: true,
  });
  await mkdir(join(backups, "2020-02-01T00-00-00.000Z-before-0.1.1"));
  const done = await team.call(updatePath, { version: "0.3.0" }, cookie);
  assert.equal(done.status, 200);
  assert.deepEqual(fake.installed, ["0.3.0"]);
  await eventually(() => fake.restarts() === 1);
  const kept = await readdir(backups);
  assert.equal(kept.length, 2);
  assert.equal(kept[0], "2020-02-01T00-00-00.000Z-before-0.1.1");
  assert.match(
    kept[1] ?? "",
    /^\d{4}-\d\d-\d\dT[\d-]+\.\d{3}Z-before-0\.3\.0$/,
  );
  assert.equal(
    await readFile(
      join(backups, kept[1] ?? "", "workspaces", workspaceId, "Plan.md"),
      "utf8",
    ),
    "# Plan\n",
  );
  const again = await team.call(updatePath, { version: "0.3.0" }, cookie);
  assert.equal(again.status, 409);
});

test("an update to this version or an older one changes nothing, and one that fails to install does not restart", async () => {
  const fake = fakeUpdates(newer);
  const { team, cookie } = await ownedTeam(fake.updates);
  for (const version of ["0.2.0", "0.1.9"]) {
    const reply = await team.call(updatePath, { version }, cookie);
    assert.equal(reply.status, 409);
  }
  const failed = await team.call(updatePath, { version: "9.9.9" }, cookie);
  assert.equal(failed.status, 400);
  assert.equal(failed.body.message, "No such release");
  assert.equal(fake.restarts(), 0);
  const retried = await team.call(updatePath, { version: "0.3.0" }, cookie);
  assert.equal(retried.status, 200);
  await eventually(() => fake.restarts() === 1);
});
