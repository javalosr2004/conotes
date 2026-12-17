import assert from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { swapForLink, whileSwapping } from "@conotes/disk";
import { TestClient, pageIdAt } from "../testing/testClient";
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
