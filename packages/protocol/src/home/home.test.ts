import { folderListRequestSchema, folderListingSchema } from "./folders";
import {
  homeViewSchema,
  joinRequestSchema,
  localKeyMessageSchema,
  moveRequestSchema,
  newWorkspaceRequestSchema,
  openFolderRequestSchema,
  serverRequestSchema,
  serverSettingsRequestSchema,
} from "./homeRequests";
import { workspacesFileSchema } from "../files/workspacesFile";
import { ids, testExamples } from "../testing/examples";
import { homeView, listing } from "../testing/homeExamples";

testExamples("folder list request", folderListRequestSchema, {
  accepts: [
    { path: "/Users/ana", hidden: false, files: false },
    { path: "C:\\Users\\ana", hidden: true, files: true },
    { path: null, hidden: false, files: false },
  ],
  rejects: [
    { path: "Projects", hidden: false, files: false },
    { path: "", hidden: false, files: false },
    { path: "/a\0b", hidden: false, files: false },
    { path: "/Users/ana", hidden: false },
    { path: "/Users/ana", hidden: false, files: false, computer: "mac" },
  ],
});

testExamples("folder listing", folderListingSchema, {
  accepts: [listing, { ...listing, path: "/", parent: null, entries: [] }],
  rejects: [
    { ...listing, path: "Projects" },
    {
      ...listing,
      entries: [{ name: "../etc", kind: "folder", link: false }],
    },
    { ...listing, entries: [{ name: "..", kind: "folder", link: false }] },
    { ...listing, entries: [{ name: "a", kind: "socket", link: false }] },
    { ...listing, truncated: undefined },
  ],
});

testExamples("join request", joinRequestSchema, {
  accepts: [
    { server: "https://team.example", mode: "local" },
    { server: "https://team.example", mode: "remote" },
  ],
  rejects: [
    { server: "https://team.example" },
    { server: "https://team.example", mode: "both" },
  ],
});

testExamples("home view", homeViewSchema, {
  accepts: [
    homeView,
    { ...homeView, localOnly: true },
    { ...homeView, workspaces: [], servers: [] },
  ],
  rejects: [
    { ...homeView, suggestedName: ".hidden" },
    { ...homeView, here: "relative" },
    {
      ...homeView,
      servers: [{ state: "joined", server: "https://team.example/path" }],
    },
    {
      ...homeView,
      workspaces: [{ id: "garden", name: "Garden", folder: "/g" }],
    },
  ],
});

testExamples("new workspace request", newWorkspaceRequestSchema, {
  accepts: [{ name: "My notes", location: "/Users/ana/CoNotes" }],
  rejects: [
    { name: "a/b", location: "/Users/ana" },
    { name: "..", location: "/Users/ana" },
    { name: "Notes", location: "CoNotes" },
    { name: "Notes" },
  ],
});

testExamples("open folder request", openFolderRequestSchema, {
  accepts: [{ folder: "/Users/ana/notes" }],
  rejects: [{ folder: "notes" }, { folder: "/x", name: "x" }],
});

testExamples("server request", serverRequestSchema, {
  accepts: [
    { server: "https://team.example" },
    { server: "http://localhost:4747" },
  ],
  rejects: [{ server: "team.example" }, { server: "ftp://team.example" }],
});

const settings = {
  permissionDefault: "ask",
  agentHandoffs: 0,
  membersUnlimited: true,
  shared: true,
};

testExamples("move request", moveRequestSchema, {
  accepts: [{ workspaceId: ids.workspace, server: "https://team.example" }],
  rejects: [
    { workspaceId: ids.workspace },
    { workspaceId: ids.workspace, server: "https://team.example/path" },
    { workspaceId: "garden", server: "https://team.example" },
  ],
});

testExamples("server settings request", serverSettingsRequestSchema, {
  accepts: [
    { server: "https://team.example", settings },
    { server: "https://team.example", settings: { shared: true } },
  ],
  rejects: [
    { server: "https://team.example/path", settings },
    { server: "https://team.example", settings: {} },
    { server: "https://team.example", settings: { shared: "yes" } },
    { server: "https://team.example", settings: { ...settings, extra: 1 } },
  ],
});

testExamples("local key message", localKeyMessageSchema, {
  accepts: [{ v: 1, type: "local.key", key: "k3E2b0Qw-x_9aZyLmN4pQrSt" }],
  rejects: [
    { v: 1, type: "local.key", key: "" },
    { v: 1, type: "local.key", key: "k3E2b0Qw-x_9aZyLmN4pQrSt", extra: 1 },
  ],
});

testExamples("workspaces file", workspacesFileSchema, {
  accepts: [
    { workspaces: [] },
    {
      workspaces: [
        {
          id: ids.workspace,
          name: "Garden",
          folder: "/Users/ana/CoNotes/Garden",
          openedAt: ids.at,
        },
      ],
    },
  ],
  rejects: [
    {},
    {
      workspaces: [
        {
          id: ids.workspace,
          name: "Garden",
          folder: "Garden",
          openedAt: ids.at,
        },
      ],
    },
    { workspaces: [{ id: ids.workspace, folder: "/g", openedAt: ids.at }] },
  ],
});
