import assert from "node:assert/strict";
import { test } from "node:test";
import { mentionsInText, plainMentions } from "@conotes/core";
import { mentionChoices } from "./mentionChoices";
import { withMentions } from "./typedMentions";

test("picked names become mentions when the comment is sent", () => {
  const body = withMentions("@Ana Lopez and @Codex, look. @Ana too", [
    { label: "Ana", target: { kind: "person", id: "u1" } },
    { label: "Ana Lopez", target: { kind: "person", id: "u2" } },
    { label: "Codex", target: { kind: "agent", id: "codex" } },
  ]);
  assert.deepEqual(
    mentionsInText(body).map((mention) => mention.target.id),
    ["u2", "codex", "u1"],
  );
  assert.equal(plainMentions(body), "@Ana Lopez and @Codex, look. @Ana too");
  assert.equal(withMentions("plain @text", []), "plain @text");
});

test("the mention picker lists agents and people by name", () => {
  const people = [
    { userId: "u1", name: "Ana" },
    { userId: "u2", name: "Bo" },
  ];
  const choices = mentionChoices(people, new Map(), "b");
  assert.deepEqual(
    choices.map((choice) => choice.target),
    [{ kind: "person", id: "u2" }],
  );
});
