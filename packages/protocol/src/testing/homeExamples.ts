import { ids } from "./examples";

export const listing = {
  path: "/Users/ana/Projects",
  parent: "/Users/ana",
  home: "/Users/ana",
  entries: [
    { name: "garden notes", kind: "folder", link: false },
    { name: "Shared", kind: "folder", link: true },
    { name: "todo.md", kind: "file", link: false },
  ],
  truncated: false,
};

const request = { path: "/Users/ana", hidden: false, files: false };

export const folderClientMessages = [
  {
    v: 1,
    type: "folders.list",
    requestId: ids.signInRequest,
    runtimeId: "mac",
    request,
  },
  {
    v: 1,
    type: "folders.list",
    requestId: ids.signInRequest,
    runtimeId: "mac",
    request: { path: null, hidden: true, files: true },
  },
];

export const folderServerMessages = [
  {
    v: 1,
    type: "folders.listed",
    requestId: ids.signInRequest,
    answer: { kind: "listed", listing },
  },
  {
    v: 1,
    type: "folders.listed",
    requestId: ids.signInRequest,
    answer: { kind: "failed", message: "You cannot read that folder" },
  },
];

export const folderServerToRuntimeMessages = [
  { v: 1, type: "folders.list", requestId: ids.signInRequest, request },
];

export const folderRuntimeToServerMessages = folderServerMessages;

export const homeView = {
  homeFolder: "/Users/ana",
  here: "/Users/ana/Projects",
  defaultLocation: "/Users/ana/CoNotes",
  suggestedName: "My notes",
  workspaces: [
    {
      id: ids.workspace,
      name: "Garden",
      folder: "/Users/ana/CoNotes/Garden",
      missing: false,
    },
  ],
  servers: [
    {
      state: "approving",
      server: "https://team.example",
      link: "https://team.example/pair#WDJB-MJHT",
      code: "WDJB-MJHT",
      expiresAt: ids.at,
    },
    {
      state: "joined",
      server: "http://localhost:4747",
      runtimeId: "8a7b6c5d-4e3f-4a2b-9c1d-0e9f8a7b6c5d",
      workspaceId: ids.workspace,
      workspaceName: "Team notes",
      owner: "Ana",
      online: true,
    },
    {
      state: "failed",
      server: "https://other.example",
      message: "The pairing code expired",
    },
  ],
};
