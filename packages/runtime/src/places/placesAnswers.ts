import type {
  PlacesAnswer,
  RuntimeToServerMessage,
  ServerToRuntimeMessage,
  PlacesRequest,
  PlacesShowRequest,
  PlacesShown,
} from "@conotes/protocol";
import { errorText } from "../agents/agentHost";
import { labelOf, viewOf } from "./placeFacts";
import type { PlacesStore } from "./placesStore";
import { changePlaces, resolvePlaces, workspacePlaces } from "./resolvePlaces";
import type { PlacesScope } from "./resolvePlaces";
import type { RuntimePlaces } from "./turnPlaces";

function failed(error: unknown): { kind: "failed"; message: string } {
  return { kind: "failed", message: errorText(error).slice(0, 2000) };
}

export async function answerPlaces(
  store: PlacesStore,
  request: PlacesRequest,
  home: string,
): Promise<PlacesAnswer> {
  try {
    const { file, madeDefault } = await store.update((before) => {
      const result = changePlaces(before, request);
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
    return {
      kind: "failed",
      message: "This computer could not read where its agents work",
    };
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
