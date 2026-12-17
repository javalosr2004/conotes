import { ids } from "./examples";

const mention = {
  kind: "mention",
  id: `mention:${ids.comment}:bo`,
  at: ids.at,
  pageId: ids.page,
  by: "Ana",
  text: "Can you check this @Bo?",
  threadId: ids.thread,
};

export const inboxClientMessages = [
  { v: 1, type: "seen.mark", target: { kind: "page", pageId: ids.page } },
  { v: 1, type: "seen.mark", target: { kind: "chat", chatId: ids.chat } },
];

export const inboxServerMessages = [
  {
    v: 1,
    type: "inbox.changed",
    items: [
      {
        unread: true,
        item: {
          kind: "asking",
          id: `asking:${ids.chat}`,
          at: ids.at,
          chatId: ids.chat,
          title: "Plan the week",
          text: "Which plan?",
        },
      },
      {
        unread: true,
        item: {
          kind: "job",
          id: `job:${ids.chat}:${ids.at}`,
          at: ids.at,
          chatId: ids.chat,
          title: "Morning brief",
          job: "Morning brief",
          failed: false,
        },
      },
      { unread: false, item: mention },
      {
        unread: false,
        item: { ...mention, kind: "reply", id: `reply:${ids.comment}:bo` },
      },
    ],
    chats: [ids.chat],
    pages: [ids.page],
  },
  {
    v: 1,
    type: "people.listed",
    people: [{ userId: "local", name: "You" }],
  },
];

export const inboxRejects = [
  { v: 1, type: "seen.mark", target: { kind: "page", pageId: "nope" } },
  {
    v: 1,
    type: "inbox.changed",
    items: [
      { unread: true, item: { ...mention, kind: "reply", threadId: null } },
    ],
    chats: [],
    pages: [],
  },
];
