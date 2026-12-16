import assert from "node:assert/strict";
import { test } from "node:test";
import { TestClient, pageIdAt } from "../testing/testClient";
import { makeWorkspace } from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";

test("search finds titles and text, including unsaved edits", async () => {
  const folder = await makeWorkspace({
    "Roadmap.md": "We ship in March.\n",
    "March notes.md": "Weather\n",
    "Garden/Beds.md": "Tomatoes go in after the frost.\n",
    "Other.md": "---\ntitle: March? No\n---\nNothing\n",
  });
  const host = await WorkspaceHost.open(folder, {
    saveDelayMs: 600_000,
    snapshotDelayMs: 600_000,
  });
  const ana = new TestClient(host, "ana");
  await ana.open(pageIdAt(host, "Garden/Beds.md"));
  ana.type(" Then basil.");
  await ana.pushUntilConfirmed();
  await ana.request({ v: 1, type: "search.query", query: "march" });
  assert.deepEqual(
    ana
      .last("search.results")
      ?.results.map(({ path, snippet }) => ({ path, snippet })),
    [
      { path: "March notes.md", snippet: "" },
      { path: "Other.md", snippet: "" },
      { path: "Roadmap.md", snippet: "We ship in March." },
    ],
  );
  await ana.request({ v: 1, type: "search.query", query: "basil frost" });
  assert.deepEqual(ana.last("search.results"), {
    v: 1,
    type: "search.results",
    query: "basil frost",
    results: [
      {
        path: "Garden/Beds.md",
        pageId: pageIdAt(host, "Garden/Beds.md"),
        title: "Beds",
        snippet: "Tomatoes go in after the frost. Then basil.",
      },
    ],
  });
  await ana.request({ v: 1, type: "search.query", query: "  " });
  assert.deepEqual(ana.last("search.results")?.results, []);
  await host.close();
});
