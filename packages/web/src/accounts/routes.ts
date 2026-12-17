export type Route =
  | { kind: "setup"; code: string }
  | { kind: "invite"; token: string }
  | { kind: "share"; linkId: string; token: string }
  | { kind: "pair"; code: string }
  | { kind: "places" }
  | { kind: "app" };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function routeOf(pathname: string, hash: string): Route {
  const secret = decodeURIComponent(hash.replace(/^#/, ""));
  if (pathname === "/setup") return { kind: "setup", code: secret };
  if (pathname === "/invite") return { kind: "invite", token: secret };
  if (pathname === "/pair") return { kind: "pair", code: secret.toUpperCase() };
  if (pathname === "/places") return { kind: "places" };
  const share = /^\/share\/([^/]+)$/.exec(pathname)?.[1] ?? "";
  if (uuid.test(share)) return { kind: "share", linkId: share, token: secret };
  return { kind: "app" };
}

export function workspaceRoot(workspaceId: string): string {
  return `/w/${workspaceId}`;
}

export function workspaceInPath(pathname: string): string | null {
  const id = /^\/w\/([^/]+)/.exec(pathname)?.[1] ?? "";
  return uuid.test(id) ? id : null;
}

export function shareUrl(
  origin: string,
  linkId: string,
  token: string,
): string {
  return `${origin}/share/${linkId}#${token}`;
}

export function inviteUrl(origin: string, token: string): string {
  return `${origin}/invite#${token}`;
}
