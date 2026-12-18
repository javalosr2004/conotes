import { createHmac, timingSafeEqual } from "node:crypto";
import {
  userIdSchema,
  workspaceIdSchema,
  workspacePathSchema,
} from "@conotes/protocol";
import { workspaceContentType } from "../http/workspaceFiles";

function signature(secret: Buffer, body: string) {
  return createHmac("sha256", secret)
    .update("embed\0" + body)
    .digest("base64url");
}

const lifetimeMs = 12 * 60 * 60_000;

export function appAddress(
  secret: Buffer,
  now: number,
  workspaceId: string,
  userId: string,
  app: string,
  search: string,
): string {
  const body = Buffer.from(
    [workspaceId, userId, now + lifetimeMs, app].join("\0"),
  ).toString("base64url");
  return `/apps/${body}.${signature(secret, body)}/${app.split("/").map(encodeURIComponent).join("/")}${search}`;
}

export function appGrant(
  secret: Buffer,
  now: number,
  pathname: string,
): { prefix: string; workspaceId: string; userId: string; app: string } | null {
  const token = pathname.split("/")[2] ?? "";
  const [body, mac] = token.split(".");
  if (!body || !mac || token !== body + "." + mac) return null;
  const expected = Buffer.from(signature(secret, body));
  const given = Buffer.from(mac);
  if (given.length !== expected.length || !timingSafeEqual(given, expected))
    return null;
  const [workspaceId, userId, expires, app] = Buffer.from(body, "base64url")
    .toString()
    .split("\0");
  if (!(Number(expires) > now)) return null;
  return {
    prefix: "/apps/" + token + "/",
    workspaceId: workspaceIdSchema.parse(workspaceId),
    userId: userIdSchema.parse(userId),
    app: workspacePathSchema.parse(app),
  };
}

export function inAppScope(app: string, path: string): boolean {
  return (
    path === app ||
    (path.startsWith(app.slice(0, app.lastIndexOf("/") + 1)) &&
      /^(image|audio|video)\//.test(workspaceContentType(path)))
  );
}
