import type {
  Place,
  PlacesChange,
  PlacesFile,
  PlacesView,
  WorkspacePlaces,
} from "@conotes/protocol";

export interface PlacesScope {
  server: string;
  workspaceId: string;
}

export interface Resolved {
  places: Place[];
  from: PlacesView["from"];
  fromPage: string | null;
}

interface PlacesAt extends PlacesScope {
  chatId: string | null;
  pages: readonly string[];
  change: PlacesChange | null;
}

const recentLimit = 10;
const chatLimit = 500;

export function workspacePlaces(
  file: PlacesFile,
  scope: PlacesScope,
): WorkspacePlaces {
  return (
    file.servers[scope.server]?.[scope.workspaceId] ?? {
      folders: {},
      pages: {},
      chats: {},
    }
  );
}

export function resolvePlaces(
  places: WorkspacePlaces,
  chatId: string | null,
  pages: readonly string[],
): Resolved {
  const chat = chatId === null ? undefined : places.chats[chatId];
  if (chat !== undefined) return { places: chat, from: "chat", fromPage: null };
  const page = pages[0];
  const own = page === undefined ? undefined : places.pages[page];
  if (page !== undefined && own !== undefined) {
    return { places: own, from: "page", fromPage: page };
  }
  for (const above of pages) {
    const folder = places.folders[above];
    if (folder !== undefined) {
      return { places: folder, from: "folder", fromPage: above };
    }
  }
  return places.workspace === undefined
    ? { places: [], from: "none", fromPage: null }
    : { places: places.workspace, from: "workspace", fromPage: null };
}

export function withList(
  record: Readonly<Record<string, Place[]>>,
  key: string,
  list: Place[] | null,
): Record<string, Place[]> {
  const rest = Object.fromEntries(
    Object.entries(record).filter(([name]) => name !== key),
  );
  return list === null ? rest : { ...rest, [key]: list };
}

export function withChat(
  chats: Readonly<Record<string, Place[]>>,
  chatId: string,
  list: Place[] | null,
): Record<string, Place[]> {
  const entries = Object.entries(withList(chats, chatId, list));
  return Object.fromEntries(entries.slice(-chatLimit));
}

function hasDefault(places: WorkspacePlaces): boolean {
  return (
    places.workspace !== undefined ||
    Object.keys(places.pages).length > 0 ||
    Object.keys(places.folders).length > 0
  );
}

function changed(
  places: WorkspacePlaces,
  at: PlacesAt,
  change: PlacesChange,
): WorkspacePlaces {
  if (change.kind === "chat") {
    if (at.chatId === null) return places;
    return {
      ...places,
      chats: withChat(places.chats, at.chatId, change.places),
    };
  }
  const page = at.pages[0];
  switch (change.level) {
    case "workspace": {
      const rest = {
        folders: places.folders,
        pages: places.pages,
        chats: places.chats,
      };
      return change.places === null
        ? rest
        : { ...rest, workspace: change.places };
    }
    case "page":
      return page === undefined
        ? places
        : { ...places, pages: withList(places.pages, page, change.places) };
    case "folder":
      return page === undefined
        ? places
        : { ...places, folders: withList(places.folders, page, change.places) };
  }
}

function added(before: readonly Place[], after: readonly Place[]): Place[] {
  const known = new Set(before.map((place) => place.path));
  return after.filter((place) => !known.has(place.path));
}

export function withRecent(
  recent: readonly Place[],
  places: readonly Place[],
): Place[] {
  const fresh = new Set(places.map((place) => place.path));
  return [
    ...places.toReversed(),
    ...recent.filter((place) => !fresh.has(place.path)),
  ].slice(0, recentLimit);
}

export function changePlaces(
  file: PlacesFile,
  at: PlacesAt,
): { file: PlacesFile; madeDefault: boolean } {
  const { change } = at;
  if (change === null) return { file, madeDefault: false };
  const before = workspacePlaces(file, at);
  let after = changed(before, at, change);
  const picked =
    change.kind === "chat"
      ? added(resolvePlaces(before, at.chatId, at.pages).places, change.places)
      : [];
  const madeDefault = picked.length > 0 && !hasDefault(before);
  if (madeDefault && change.kind === "chat") {
    after = { ...after, workspace: change.places };
  }
  return {
    file: {
      servers: {
        ...file.servers,
        [at.server]: { ...file.servers[at.server], [at.workspaceId]: after },
      },
      recent: withRecent(file.recent, picked),
    },
    madeDefault,
  };
}
