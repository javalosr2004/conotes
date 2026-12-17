import { ids } from "./examples";

export const appFolder = { kind: "folder", path: "/Users/ana/code/app" };
export const specFile = { kind: "file", path: "/Users/ana/docs/spec.pdf" };

export const placesView = {
  places: [
    { ...appFolder, branch: "main", missing: false },
    { ...specFile, branch: null, missing: false },
  ],
  from: "folder",
  fromPage: ids.page,
  defaults: { page: null, folder: [appFolder], workspace: null },
  recent: [{ ...appFolder, branch: "main", missing: false }],
  home: "/Users/ana",
};

export const placesRequests = [
  { chatId: ids.chat, pages: [ids.page], change: null },
  { chatId: null, pages: [], change: null },
  {
    chatId: ids.chat,
    pages: [],
    change: { kind: "chat", places: [appFolder, specFile] },
  },
  { chatId: ids.chat, pages: [], change: { kind: "chat", places: [] } },
  {
    chatId: null,
    pages: [ids.page],
    change: { kind: "default", level: "folder", places: [appFolder] },
  },
  {
    chatId: null,
    pages: [],
    change: { kind: "default", level: "workspace", places: null },
  },
];

const answered = {
  v: 1,
  type: "places.answered",
  requestId: ids.signInRequest,
};

export const placeClientMessages = placesRequests.map((request) => ({
  v: 1,
  type: "places.ask",
  requestId: ids.signInRequest,
  runtimeId: "mac",
  request,
}));

export const placeServerMessages = [
  {
    ...answered,
    answer: { kind: "shown", view: placesView, madeDefault: true },
  },
  {
    ...answered,
    answer: { kind: "failed", message: "That computer is offline" },
  },
];

export const placeServerToRuntimeMessages = placesRequests.map((request) => ({
  v: 1,
  type: "places.ask",
  requestId: ids.signInRequest,
  request,
}));

export const placeRuntimeToServerMessages = placeServerMessages;

export const placesFile = {
  servers: {
    local: {
      [ids.workspace]: {
        workspace: [appFolder],
        folders: { [ids.page]: [appFolder, specFile] },
        pages: {},
        chats: { [ids.chat]: [] },
      },
    },
    "https://team.example": {
      [ids.workspace]: { folders: {}, pages: {}, chats: {} },
    },
  },
  recent: [appFolder, specFile],
};
