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

export async function workspaceFrom(
  path: "/api/home/workspaces" | "/api/home/open",
  body: unknown,
): Promise<Answer<string>> {
  const answer = await askServer(path, body, workspaceRefSchema);
  return answer.ok ? { ok: true, value: answer.value.workspaceId } : answer;
}

export function askHome(
  path: "/api/home/forget" | "/api/home/servers" | "/api/home/servers/leave",
  body: unknown,
): Promise<Answer<object>> {
  return askServer(path, body, anything);
}
