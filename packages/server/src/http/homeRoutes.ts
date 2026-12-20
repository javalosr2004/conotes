import type { IncomingMessage, ServerResponse } from "node:http";
import {
  folderListRequestSchema,
  moveRequestSchema,
  newWorkspaceRequestSchema,
  openFolderRequestSchema,
  placesRequestSchema,
  serverRequestSchema,
  joinRequestSchema,
  serverModeRequestSchema,
  serverSettingsRequestSchema,
  workspaceRefSchema,
} from "@conotes/protocol";
import type {
  FolderAnswer,
  FolderListRequest,
  HomeView,
  MoveRequest,
  NewWorkspaceRequest,
  OpenFolderRequest,
  PlacesAnswer,
  PlacesRequest,
  JoinRequest,
  ServerModeRequest,
  ServerSettingsRequest,
  WorkspaceRef,
} from "@conotes/protocol";
import type { PageServer } from "../socket/teamPages";
import type { WorkspaceSummary } from "../socket/acceptSockets";
import type { WorkspaceHost } from "../workspace/workspaceHost";
import { ApiRefusal, readJson, sendJson } from "./apiMessages";

export interface LocalHome {
  upstream?: (host: WorkspaceHost) => PageServer | undefined;
  workspaces: () => Omit<WorkspaceSummary, "filesRoot">[];
  open: (workspaceId: string) => Promise<WorkspaceHost | null>;
  view: () => Promise<HomeView>;
  createWorkspace: (request: NewWorkspaceRequest) => Promise<string>;
  openFolder: (request: OpenFolderRequest) => Promise<WorkspaceRef>;
  forgetWorkspace: (workspaceId: string) => Promise<void>;
  listFolder: (request: FolderListRequest) => Promise<FolderAnswer>;
  joinServer: (request: JoinRequest) => Promise<void>;
  leaveServer: (server: string) => Promise<void>;
  configureServer: (request: ServerSettingsRequest) => Promise<void>;
  setServerMode: (request: ServerModeRequest) => Promise<void>;
  moveWorkspace: (request: MoveRequest) => Promise<void>;
  clearMove: (workspaceId: string) => void;
  places: (request: PlacesRequest) => Promise<PlacesAnswer>;
}

export async function answerHomeRequest(
  home: LocalHome,
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
  relist: () => void,
): Promise<void> {
  if (request.method === "GET" && pathname === "/api/home") {
    sendJson(response, await home.view());
    return;
  }
  if (request.method !== "POST") {
    throw new ApiRefusal("not-found", "No such request");
  }
  switch (pathname) {
    case "/api/home/workspaces": {
      const body = await readJson(request, newWorkspaceRequestSchema);
      const workspaceId = await home.createWorkspace(body);
      relist();
      sendJson(response, { workspaceId });
      return;
    }
    case "/api/home/open": {
      const body = await readJson(request, openFolderRequestSchema);
      const opened = await home.openFolder(body);
      relist();
      sendJson(response, opened);
      return;
    }
    case "/api/home/forget": {
      const body = await readJson(request, workspaceRefSchema);
      await home.forgetWorkspace(body.workspaceId);
      relist();
      sendJson(response, {});
      return;
    }
    case "/api/home/moves": {
      const body = await readJson(request, moveRequestSchema);
      await home.moveWorkspace(body);
      sendJson(response, {});
      return;
    }
    case "/api/home/moves/clear": {
      const body = await readJson(request, workspaceRefSchema);
      home.clearMove(body.workspaceId);
      sendJson(response, {});
      return;
    }
    case "/api/home/folders": {
      const body = await readJson(request, folderListRequestSchema);
      sendJson(response, await home.listFolder(body));
      return;
    }
    case "/api/home/places": {
      const body = await readJson(request, placesRequestSchema);
      sendJson(response, await home.places(body));
      return;
    }
    case "/api/home/servers": {
      await home.joinServer(await readJson(request, joinRequestSchema));
      sendJson(response, {});
      return;
    }
    case "/api/home/servers/leave": {
      const body = await readJson(request, serverRequestSchema);
      await home.leaveServer(body.server);
      sendJson(response, {});
      return;
    }
    case "/api/home/servers/settings": {
      const body = await readJson(request, serverSettingsRequestSchema);
      await home.configureServer(body);
      sendJson(response, {});
      return;
    }
    case "/api/home/servers/mode": {
      const body = await readJson(request, serverModeRequestSchema);
      await home.setServerMode(body);
      relist();
      sendJson(response, {});
      return;
    }
    default:
      throw new ApiRefusal("not-found", "No such request");
  }
}
