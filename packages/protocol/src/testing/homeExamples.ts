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

const movedFrom = {
  workspaceId: ids.workspace,
  name: "Garden",
  folder: "/Users/ana/CoNotes/Garden",
  server: "https://team.example",
};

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
      address: "https://team.example",
      server: "https://team.example",
      link: "https://team.example/pair#WDJB-MJHT",
      code: "WDJB-MJHT",
      expiresAt: ids.at,
    },
    {
      state: "joined",
      address: `http://localhost:4747/w/${ids.workspace}`,
      server: "http://localhost:4747",
      runtimeId: "8a7b6c5d-4e3f-4a2b-9c1d-0e9f8a7b6c5d",
      workspaceId: ids.workspace,
      workspaceName: "Team notes",
      owner: "Ana",
      online: true,
      settings: {
        permissionDefault: "ask",
        agentHandoffs: 10,
        membersUnlimited: false,
        shared: true,
      },
    },
    {
      state: "failed",
      address: "https://other.example",
      server: "https://other.example",
      message: "The pairing code expired",
    },
  ],
  moves: [
    { state: "starting", ...movedFrom },
    {
      state: "approving",
      ...movedFrom,
      link: "https://team.example/pair#WDJB-MJHT",
      code: "WDJB-MJHT",
    },
    { state: "copying", ...movedFrom, copied: 3, files: 12 },
    { state: "finishing", ...movedFrom },
    { state: "moved", ...movedFrom, synced: true },
    { state: "failed", ...movedFrom, message: "The pairing code expired" },
  ],
};
