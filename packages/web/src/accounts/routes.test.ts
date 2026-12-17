import assert from "node:assert/strict";
import { test } from "node:test";
import { routeOf, shareUrl, workspaceInPath } from "./routes";

const linkId = "6f7a8b9c-0d1e-4f2a-8b3c-4d5e6f7a8b9c";

test("account links keep their secret in the fragment", () => {
  assert.deepEqual(routeOf("/setup", "#ab-cd"), {
    kind: "setup",
    code: "ab-cd",
  });
  assert.deepEqual(routeOf("/invite", "#token"), {
    kind: "invite",
    token: "token",
  });
  assert.deepEqual(routeOf("/pair", "#7k2m-q9xd"), {
    kind: "pair",
    code: "7K2M-Q9XD",
  });
  const url = new URL(shareUrl("https://team.example", linkId, "secret"));
  assert.deepEqual(routeOf(url.pathname, url.hash), {
    kind: "share",
    linkId,
    token: "secret",
  });
  assert.deepEqual(routeOf("/places", "#server=x"), { kind: "places" });
  assert.deepEqual(routeOf("/share/Roadmap", "#x"), { kind: "app" });
  assert.deepEqual(routeOf("/Roadmap", ""), { kind: "app" });
});

test("team page addresses start with their workspace", () => {
  assert.equal(workspaceInPath(`/w/${linkId}/Roadmap/Q1%20plan`), linkId);
  assert.equal(workspaceInPath(`/w/${linkId}`), linkId);
  assert.equal(workspaceInPath("/w/Roadmap"), null);
  assert.equal(workspaceInPath("/Roadmap"), null);
});
