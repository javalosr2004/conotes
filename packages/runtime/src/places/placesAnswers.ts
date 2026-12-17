import { realpath, stat } from "node:fs/promises";
import { dirname } from "node:path";
import type {
  Place,
  PlacesAnswer,
  PlacesFile,
  RuntimeToServerMessage,
  ServerToRuntimeMessage,
  PlacesRequest,
  PlacesShowRequest,
  PlacesShown,
} from "@conotes/protocol";
import { hiddenFolders, unsafeFolderReason } from "../folders/unsafeFolder";
import { errorText, Explained } from "../sentErrors";
import { hasDotSegment } from "../turns/pathRoots";
import { labelOf, viewOf } from "./placeFacts";
import type { PlacesStore } from "./placesStore";
import { changePlaces, resolvePlaces, workspacePlaces } from "./resolvePlaces";
import type { PlacesScope } from "./resolvePlaces";
import { unreadablePlaces } from "./turnPlaces";
import type { RuntimePlaces } from "./turnPlaces";

async function chosen(place: Place, home: string): Promise<Place> {
  const real = await realpath(place.path).catch(() => null);
  const found = real === null ? null : await stat(real).catch(() => null);
  const fits = place.kind === "folder" ? found?.isDirectory() : found?.isFile();
  if (real === null || fits !== true) {
    throw new Explained(`That ${place.kind} does not exist`);
  }
  const folder = place.kind === "folder" ? real : dirname(real);
  const unsafe =
    (await unsafeFolderReason(folder, home)) ??
    (hasDotSegment(real) ? hiddenFolders : null);
  if (unsafe !== null) throw new Explained(unsafe);
  return { kind: place.kind, path: real };
}

function listed(file: PlacesFile, scope: PlacesScope): Set<string> {
  const places = workspacePlaces(file, scope);
  return new Set(
    [
      ...file.recent,
      ...(places.workspace ?? []),
      ...[places.folders, places.pages, places.chats].flatMap((lists) =>
        Object.values(lists).flat(),
      ),
    ].map((place) => place.path),
  );
}

async function checked(
  store: PlacesStore,
  request: PlacesRequest,
  home: string,
): Promise<PlacesRequest> {
  const { change } = request;
  if (change?.places == null) return request;
  const known = listed(await store.read(), request);
  const places = await Promise.all(
    change.places.map((place) =>
      known.has(place.path) ? Promise.resolve(place) : chosen(place, home),
    ),
  );
  const unique = places.filter(
    (place, index) =>
      places.findIndex((other) => other.path === place.path) === index,
  );
  return {
    ...request,
    change:
      change.kind === "chat"
        ? { kind: "chat", places: unique }
        : { ...change, places: unique },
  };
}

function failed(error: unknown): { kind: "failed"; message: string } {
  return { kind: "failed", message: errorText(error).slice(0, 2000) };
}

export async function answerPlaces(
  store: PlacesStore,
  request: PlacesRequest,
  home: string,
): Promise<PlacesAnswer> {
  try {
    const change = await checked(store, request, home);
    const { file, madeDefault } = await store.update((before) => {
      const result = changePlaces(before, change);
      return { file: result.file, result };
    });
    const places = workspacePlaces(file, request);
    const resolved = resolvePlaces(places, request.chatId, request.pages);
    const page = request.pages[0];
    return {
      kind: "shown",
      madeDefault,
      view: {
        ...resolved,
        places: await Promise.all(resolved.places.map(viewOf)),
        defaults: {
          page: page === undefined ? null : (places.pages[page] ?? null),
          folder: page === undefined ? null : (places.folders[page] ?? null),
          workspace: places.workspace ?? null,
        },
        recent: await Promise.all(file.recent.map(viewOf)),
        home,
      },
    };
  } catch (error) {
    return failed(error);
  }
}

export async function showPlaces(
  store: PlacesStore,
  scope: PlacesScope,
  request: PlacesShowRequest,
): Promise<PlacesShown> {
  try {
    const places = workspacePlaces(await store.read(), scope);
    const resolved = resolvePlaces(places, request.chatId, request.pages);
    const views = await Promise.all(resolved.places.map(viewOf));
    return { kind: "shown", ...resolved, places: views.map(labelOf) };
  } catch (error) {
    console.error("Could not show where this computer's agents work", error);
    return { kind: "failed", message: unreadablePlaces };
  }
}

export async function placesShownFor(
  places: RuntimePlaces | undefined,
  message: Extract<ServerToRuntimeMessage, { type: "places.show" }>,
): Promise<RuntimeToServerMessage> {
  const answer: PlacesShown =
    places === undefined
      ? { kind: "failed", message: "This computer keeps no folders here" }
      : await showPlaces(places.store, places, message.request);
  return {
    v: 1,
    type: "places.shown",
    requestId: message.requestId,
    answer,
  };
}
