import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { mentionMarkdown } from "@conotes/core";
import { runtimeToServerMessageSchema } from "@conotes/protocol";
import { newChat } from "./testing/agentTabs";
import type { Tab } from "./testing/agentTabs";
import { editingTeam } from "./testing/editingTeam";
import { eventually } from "./testing/remoteTeam";

const said = "Here is a streamed reply.";
const body = `${mentionMarkdown("Answer", { kind: "agent", id: "answer" })} is it done?`;
const anchor = { quote: "Ship", before: "", after: "" };

function bodies(tab: Tab, threadId: string): string[] {
  const last = tab
    .of("thread.changed")
    .findLast((message) => message.thread.id === threadId);
  return last?.thread.comments.map((comment) => comment.body) ?? [];
}

for (const mode of ["local", "remote"] as const) {
  test(`${mode} posts an agent's last words in the thread, from its own chat or the current one`, async () => {
    const { tab, mate, pageId, runtime, proxy } = await editingTeam(mode);
    const comment = (threadId: string, chatId: string | null) => {
      tab.send({
        type: "comment.create",
        pageId,
        threadId,
        commentId: randomUUID(),
        anchor,
        body,
        toAgent: chatId === null ? null : { chatId },
      });
    };
    const asked = randomUUID();
    comment(asked, null);
    await eventually(() => bodies(mate, asked).length === 2, "the answer");
    assert.deepEqual(bodies(mate, asked), [body, said]);

    const chatId = await newChat(tab, { runtime }, "answer");
    const current = randomUUID();
    comment(current, chatId);
    await eventually(() => bodies(mate, current).length === 2, "the chat");
    assert.deepEqual(bodies(mate, current), [body, said]);
    const sent = tab
      .of("thread.changed")
      .findLast((message) => message.thread.id === current)?.thread
      .comments[0]?.sentTo;
    assert.equal(sent?.chatId, chatId);

    if (proxy === null) return;
    assert.ok(!JSON.stringify(mate.messages).includes(chatId));
    const sessions = (kind: "open" | "close") =>
      proxy.frames.flatMap(({ path, out, text }) => {
        if (path !== "/runtime" || !out) return [];
        const message = runtimeToServerMessageSchema.parse(JSON.parse(text));
        return message.type === "pageEdit.send" && message.edit.kind === kind
          ? [message.label]
          : [];
      });
    await eventually(() => sessions("close").length === 2, "both closed");
    assert.deepEqual(sessions("open").toSorted(), sessions("close").toSorted());
  });
}
