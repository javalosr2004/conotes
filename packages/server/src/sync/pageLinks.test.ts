import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { swapForLink, whileSwapping } from "@conotes/disk";
import { fakeRuntimeKey, fakeRuntimeStatus } from "../testing/fakeRuntime";
import { TestClient, pageIdAt } from "../testing/testClient";
import { readText } from "../testing/workspaceFolder";
import { makeWorkspace } from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";

const links = { skip: process.platform === "win32" };
const secret = "PRIVATE KEY";

async function pagesBesideSecrets(saveDelayMs: number) {
  const folder = await makeWorkspace({
    "docs/Plan.md": "First\n",
    "docs/Other.md": "Other\n",
  });
  const outside = await realpath(await mkdtemp(join(tmpdir(), "conotes-out-")));
  after(() => rm(outside, { recursive: true, force: true }));
  for (const name of ["Plan.md", "Other.md"]) {
    await writeFile(join(outside, name), `${secret}\n`);
  }
  const host = await WorkspaceHost.open(folder, {
    saveDelayMs,
    snapshotDelayMs: 600_000,
  });
  const untouched = async () => {
    assert.deepEqual((await readdir(outside)).sort(), ["Other.md", "Plan.md"]);
    for (const name of ["Plan.md", "Other.md"]) {
      assert.equal(await readFile(join(outside, name), "utf8"), `${secret}\n`);
    }
  };
  return { folder, outside, host, docs: join(folder, "docs"), untouched };
}

test(
  "a page whose folder became a link is never saved or loaded through it",
  links,
  async () => {
    const { outside, host, docs, untouched } =
      await pagesBesideSecrets(600_000);
    const ana = new TestClient(host, "ana");
    await ana.open(pageIdAt(host, "docs/Plan.md"));
    ana.type(" typed");
    await ana.pushUntilConfirmed();
    await swapForLink(docs, outside);
    const ben = new TestClient(host, "ben");
    await ben.open(pageIdAt(host, "docs/Other.md")).catch(() => undefined);
    await host.close().catch(() => undefined);
    await untouched();
    assert.doesNotMatch(ana.text(), new RegExp(secret));
    assert.doesNotMatch(
      ben.state === null ? "" : ben.text(),
      new RegExp(secret),
    );
  },
);

test("page saves racing a folder swap never land outside", links, async () => {
  const { outside, host, docs, untouched } = await pagesBesideSecrets(5);
  const ana = new TestClient(host, "ana");
  await ana.open(pageIdAt(host, "docs/Plan.md"));
  await whileSwapping(docs, outside, async () => {
    ana.type("x");
    await ana.pushUntilConfirmed();
    await host.idle();
  });
  await host.close().catch(() => undefined);
  await untouched();
  assert.doesNotMatch(ana.text(), new RegExp(secret));
});

test(
  "a page save stages nothing outside when the scratch folder is a link",
  links,
  async () => {
    const { folder, outside, host, untouched } =
      await pagesBesideSecrets(600_000);
    await mkdir(join(folder, ".conotes"), { recursive: true });
    await rm(join(folder, ".conotes", "tmp"), { recursive: true, force: true });
    await symlink(outside, join(folder, ".conotes", "tmp"));
    const seen: string[][] = [];
    const computer = host.attachRuntime(
      { userId: "local", name: "You" },
      {
        send: (message) => {
          if (message.type === "file.update") seen.push(readdirSync(outside));
        },
        drained: () => Promise.resolve(),
      },
    );
    await computer.receive({
      v: 1,
      type: "runtime.hello",
      runtimeId: "test-computer",
      publicKey: fakeRuntimeKey,
      status: fakeRuntimeStatus,
    });
    const ana = new TestClient(host, "ana");
    await ana.open(pageIdAt(host, "docs/Plan.md"));
    ana.type(" saved");
    await ana.pushUntilConfirmed();
    await host.close();
    assert.ok(seen.length > 0);
    for (const names of seen)
      assert.deepEqual(names.sort(), ["Other.md", "Plan.md"]);
    await untouched();
    assert.match(await readText(folder, "docs/Plan.md"), /First saved/);
  },
);
