import { stat } from "node:fs/promises";
import { basename } from "node:path";
import type { Place } from "@conotes/protocol";
import type { PlacesStore } from "./placesStore";
import { resolvePlaces, withList, workspacePlaces } from "./resolvePlaces";
import type { PlacesScope } from "./resolvePlaces";

export interface RuntimePlaces extends PlacesScope {
  store: PlacesStore;
}

export interface SessionWhere {
  cwd: string;
  extraFolders: string[];
  files: string[];
}

export async function stickPlaces(
  places: RuntimePlaces,
  chatId: string,
  pages: readonly string[],
): Promise<Place[]> {
  return places.store.update((file) => {
    const workspace = workspacePlaces(file, places);
    const resolved = resolvePlaces(workspace, chatId, pages);
    if (resolved.from === "chat" || resolved.from === "none") {
      return { file, result: resolved.places };
    }
    const kept = {
      ...workspace,
      chats: { ...workspace.chats, [chatId]: resolved.places },
    };
    return {
      file: {
        ...file,
        servers: {
          ...file.servers,
          [places.server]: {
            ...file.servers[places.server],
            [places.workspaceId]: kept,
          },
        },
      },
      result: resolved.places,
    };
  });
}

export async function forgetChatPlaces(
  places: RuntimePlaces | undefined,
  chatId: string,
): Promise<void> {
  if (places === undefined) return;
  await places.store
    .update((file) => {
      const workspace = workspacePlaces(file, places);
      if (workspace.chats[chatId] === undefined) return { file, result: null };
      const chats = withList(workspace.chats, chatId, null);
      return {
        file: {
          ...file,
          servers: {
            ...file.servers,
            [places.server]: {
              ...file.servers[places.server],
              [places.workspaceId]: { ...workspace, chats },
            },
          },
        },
        result: null,
      };
    })
    .catch((error: unknown) => {
      console.error("Could not forget a deleted chat's places", error);
    });
}

export async function whereOf(
  places: readonly Place[],
  workspace: string,
): Promise<SessionWhere> {
  const folders = places.flatMap((place) =>
    place.kind === "folder" ? [place.path] : [],
  );
  const cwd = folders[0] ?? workspace;
  if (
    cwd !== workspace &&
    !(await stat(cwd).catch(() => null))?.isDirectory()
  ) {
    throw new Error(
      `The folder “${basename(cwd)}” is gone. Choose another for this chat in its folder chip.`,
    );
  }
  return {
    cwd,
    extraFolders: [...new Set([...folders.slice(1), workspace])].filter(
      (folder) => folder !== cwd,
    ),
    files: places.flatMap((place) =>
      place.kind === "file" ? [place.path] : [],
    ),
  };
}

export function whereNote(where: SessionWhere, workspace: string): string {
  if (where.cwd === workspace && where.files.length === 0) return "";
  const extra = where.extraFolders.filter((folder) => folder !== workspace);
  return [
    `Work in ${where.cwd}.`,
    extra.length === 0 ? "" : ` You may also use ${extra.join(", ")}.`,
    where.files.length === 0
      ? ""
      : ` Read these files when they help: ${where.files.join(", ")}.`,
    where.cwd === workspace
      ? ""
      : ` The CoNotes pages live in ${workspace}; change pages there.`,
    "\n\n",
  ].join("");
}

export async function turnPlaces(
  places: RuntimePlaces | undefined,
  turn: { chatId: string; pages?: string[] | undefined },
  folder: string,
): Promise<{ where: SessionWhere; places: string[] }> {
  const chosen =
    places === undefined
      ? []
      : await stickPlaces(places, turn.chatId, turn.pages ?? []);
  return {
    where: await whereOf(chosen, folder),
    places: chosen.map((place) => place.path),
  };
}
