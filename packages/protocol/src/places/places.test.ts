import {
  placeListSchema,
  placesAnswerSchema,
  placesRequestSchema,
  placesViewSchema,
} from "./places";
import { placesFileSchema } from "../files/placesFile";
import { ids, testExamples } from "../testing/examples";
import {
  appFolder,
  placesFile,
  placesRequests,
  placesView,
  specFile,
} from "../testing/placeExamples";

testExamples("place list", placeListSchema, {
  accepts: [[], [appFolder, specFile], [{ kind: "folder", path: "C:\\code" }]],
  rejects: [
    [appFolder, appFolder],
    [{ kind: "folder", path: "code/app" }],
    [{ kind: "link", path: "/Users/ana" }],
    [{ ...appFolder, name: "app" }],
    Array.from({ length: 33 }, (_, index) => ({
      kind: "folder",
      path: `/f${String(index)}`,
    })),
  ],
});

testExamples("places request", placesRequestSchema, {
  accepts: placesRequests,
  rejects: [
    { chatId: null, pages: [], change: { kind: "chat", places: [] } },
    {
      chatId: ids.chat,
      pages: [],
      change: { kind: "default", level: "page", places: [appFolder] },
    },
    { chatId: ids.chat, pages: ["Roadmap.md"], change: null },
    { chatId: ids.chat, change: null },
    {
      chatId: ids.chat,
      pages: [],
      change: { kind: "default", level: "everywhere", places: null },
    },
  ],
});

testExamples("places view", placesViewSchema, {
  accepts: [
    placesView,
    {
      ...placesView,
      places: [],
      from: "none",
      fromPage: null,
      recent: [],
    },
  ],
  rejects: [
    { ...placesView, from: "server" },
    { ...placesView, home: "~" },
    { ...placesView, places: [appFolder] },
    { ...placesView, defaults: { page: null, folder: null } },
  ],
});

testExamples("places answer", placesAnswerSchema, {
  accepts: [
    { kind: "shown", view: placesView, madeDefault: false },
    { kind: "failed", message: "That computer is offline" },
  ],
  rejects: [
    { kind: "shown", view: placesView },
    { kind: "failed", message: "" },
  ],
});

testExamples("places file", placesFileSchema, {
  accepts: [placesFile, { servers: {}, recent: [] }],
  rejects: [
    { servers: { "team.example": {} }, recent: [] },
    { servers: { "https://team.example/path": {} }, recent: [] },
    { servers: { local: { garden: { folders: {}, pages: {}, chats: {} } } } },
    {
      servers: {
        local: { [ids.workspace]: { folders: {}, pages: {}, chats: {} } },
      },
      recent: [appFolder, appFolder].concat(
        Array.from({ length: 9 }, () => specFile),
      ),
    },
    {
      servers: {
        local: {
          [ids.workspace]: {
            folders: { "Roadmap.md": [] },
            pages: {},
            chats: {},
          },
        },
      },
      recent: [],
    },
  ],
});
