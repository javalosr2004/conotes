import assert from "node:assert/strict";
import { test } from "node:test";
import { mentionsInText, plainMentions } from "@conotes/core";
import { mentionChoices } from "./mentionChoices";
import { withMentions } from "./typedMentions";

test("picked names become mentions when the comment is sent", () => {
  const { body, chatId } = withMentions(
    "@Ana Lopez and @Codex, look. @Ana too",
    [
      { label: "Ana", target: { kind: "person", id: "u1" } },
      { label: "Ana Lopez", target: { kind: "person", id: "u2" } },
      { label: "Codex", target: { kind: "agent", id: "codex" } },
    ],
  );
  assert.deepEqual(
    mentionsInText(body).map((mention) => mention.target.id),
    ["u2", "codex", "u1"],
  );
  assert.equal(plainMentions(body), "@Ana Lopez and @Codex, look. @Ana too");
  assert.equal(chatId, null);
  assert.equal(withMentions("plain @text", []).body, "plain @text");
});

test("the current chat is named by its agent and says which chat to go on with", () => {
  const target = { kind: "agent" as const, id: "codex" };
  const known = [
    { label: "Current chat", target, chat: { id: "c1", agentName: "Codex" } },
    { label: "Codex", target },
  ];
  const sent = withMentions("@Current chat shorten this", known);
  assert.equal(plainMentions(sent.body), "@Codex shorten this");
  assert.equal(sent.chatId, "c1");
  assert.equal(withMentions("@Codex shorten this", known).chatId, null);
});

test("a longer word that starts with a name is not that name", () => {
  const known = [{ label: "Pi", target: { kind: "agent" as const, id: "pi" } }];
  assert.equal(withMentions("@Pizza", known).body, "@Pizza");
  assert.equal(mentionsInText(withMentions("@Pi.", known).body).length, 1);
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
