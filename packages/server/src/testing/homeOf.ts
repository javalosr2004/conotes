import type { LocalHome } from "../http/homeRoutes";
import { ApiRefusal } from "../http/apiMessages";
import type { WorkspaceHost } from "../workspace/workspaceHost";

function refused(): Promise<never> {
  return Promise.reject(new ApiRefusal("not-found", "No home in this test"));
}

export function homeOf(hosts: readonly WorkspaceHost[]): LocalHome {
  return {
    workspaces: () =>
      hosts.map(({ id, name }) => ({ id, name, private: true })),
    open: (workspaceId) =>
      Promise.resolve(hosts.find((host) => host.id === workspaceId) ?? null),
    view: refused,
    createWorkspace: refused,
    openFolder: refused,
    forgetWorkspace: refused,
    listFolder: refused,
    joinServer: refused,
    leaveServer: refused,
    configureServer: refused,
    setServerMode: refused,
    moveWorkspace: refused,
    clearMove: () => undefined,
    places: refused,
  };
}
