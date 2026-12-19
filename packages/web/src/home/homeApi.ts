import {
  folderAnswerSchema,
  homeViewSchema,
  placesAnswerSchema,
  workspaceRefSchema,
} from "@conotes/protocol";
import type {
  FolderAnswer,
  FolderListRequest,
  HomeView,
  PlacesAnswer,
  PlacesRequest,
  WorkspaceRef,
} from "@conotes/protocol";
import { anything, askServer } from "../accounts/accountApi";
import type { Answer } from "../accounts/accountApi";

export function readHome(): Promise<Answer<HomeView>> {
  return askServer("/api/home", undefined, homeViewSchema);
}

export async function listFolders(
  request: FolderListRequest,
): Promise<FolderAnswer> {
  const answer = await askServer(
    "/api/home/folders",
    request,
    folderAnswerSchema,
  );
  return answer.ok
    ? answer.value
    : { kind: "failed", message: answer.error.message };
}

export async function askPlaces(request: PlacesRequest): Promise<PlacesAnswer> {
  const answer = await askServer(
    "/api/home/places",
    request,
    placesAnswerSchema,
  );
  return answer.ok
    ? answer.value
    : { kind: "failed", message: answer.error.message };
}

export function workspaceFrom(
  path: "/api/home/workspaces" | "/api/home/open",
  body: unknown,
): Promise<Answer<WorkspaceRef>> {
  return askServer(path, body, workspaceRefSchema);
}

export function askHome(
  path:
    | "/api/home/forget"
    | "/api/home/moves"
    | "/api/home/moves/clear"
    | "/api/home/servers"
    | "/api/home/servers/leave"
    | "/api/home/servers/mode"
    | "/api/home/servers/settings",
  body: unknown,
): Promise<Answer<object>> {
  return askServer(path, body, anything);
}
