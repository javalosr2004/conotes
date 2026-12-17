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

const local = { server: "local", workspaceId: ids.workspace };

export const placesRequests = [
  { ...local, chatId: ids.chat, pages: [ids.page], change: null },
  {
    server: "https://team.example",
    workspaceId: ids.workspace,
    chatId: null,
    pages: [],
    change: null,
  },
  {
    ...local,
    chatId: ids.chat,
    pages: [],
    change: { kind: "chat", places: [appFolder, specFile] },
  },
  {
    ...local,
    chatId: ids.chat,
    pages: [],
    change: { kind: "chat", places: [] },
  },
  {
    ...local,
    chatId: null,
    pages: [ids.page],
    change: { kind: "default", level: "folder", places: [appFolder] },
  },
  {
    ...local,
    chatId: null,
    pages: [],
    change: { kind: "default", level: "workspace", places: null },
  },
];

export const placesShown = {
  kind: "shown",
  places: [
    { kind: "folder", name: "app", branch: "main", missing: false },
    { kind: "file", name: "spec.pdf", branch: null, missing: true },
  ],
  from: "chat",
  fromPage: null,
};

const shown = { v: 1, type: "places.shown", requestId: ids.signInRequest };
const show = { chatId: ids.chat, pages: [ids.page] };

export const placeClientMessages = [
  {
    v: 1,
    type: "places.show",
    requestId: ids.signInRequest,
    runtimeId: "mac",
    request: show,
  },
];

export const placeServerMessages = [
  { ...shown, answer: placesShown },
  {
    ...shown,
    answer: { kind: "failed", message: "That computer is offline" },
  },
];

export const placeServerToRuntimeMessages = [
  {
    v: 1,
    type: "places.show",
    requestId: ids.signInRequest,
    request: { chatId: null, pages: [] },
  },
];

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
