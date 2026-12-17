import { placesRequestSchema, runtimeIdSchema } from "@conotes/protocol";
import type { PlaceLabel, PlaceView } from "@conotes/protocol";
import { ancestorsOf, entryById } from "../workspace/pageTree";
import type { TreeSource } from "../workspace/pageTree";

export interface PickFor {
  server: string;
  workspaceId: string;
  chatId: string;
  pages: readonly string[];
}

export function pagesAt(tree: TreeSource, pageId: string | null): string[] {
  const entry = pageId === null ? undefined : entryById(tree, pageId);
  if (entry?.id == null) return [];
  const above = ancestorsOf(tree, entry.path).flatMap((parent) =>
    parent.id === null ? [] : [parent.id],
  );
  return [entry.id, ...above.toReversed()];
}

export function chipText(places: readonly PlaceLabel[]): string {
  const first = places.find((place) => place.kind === "folder");
  const more = places.length - (first === undefined ? 0 : 1);
  if (first?.missing === true) return `${first.name} is gone`;
  const where =
    first === undefined
      ? "in this workspace"
      : `in ${first.name}${first.branch === null ? "" : ` · ${first.branch}`}`;
  return more === 0 ? where : `${where} +${String(more)}`;
}

export function onlyFirstNote(
  places: readonly PlaceLabel[],
  agent: string | null,
): string | null {
  const folders = places.filter((place) => place.kind === "folder").length;
  return agent === null || folders < 2
    ? null
    : `${agent} can only work in the first folder`;
}

export function labelOfView(view: PlaceView): PlaceLabel {
  const name = view.path.split(/[\\/]/).findLast((part) => part !== "");
  return {
    kind: view.kind,
    name: name === undefined || /^[A-Za-z]:$/.test(name) ? "Disk" : name,
    branch: view.branch,
    missing: view.missing,
  };
}

function loopback(value: string | null): string | null {
  if (value === null || !URL.canParse(value)) return null;
  const url = new URL(value);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  return local && url.protocol === "http:" && url.origin === value
    ? value
    : null;
}

export function pickerHint(
  hash: string,
): { runtimeId: string; picker: string } | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const runtimeId = runtimeIdSchema.safeParse(params.get("computer"));
  const picker = loopback(params.get("picker"));
  return runtimeId.success && picker !== null
    ? { runtimeId: runtimeId.data, picker }
    : null;
}

export function pickerUrl(picker: string, request: PickFor): string {
  const params = new URLSearchParams({
    server: request.server,
    workspace: request.workspaceId,
    chat: request.chatId,
    pages: request.pages.join(","),
  });
  return `${picker}/places#${params.toString()}`;
}

export function pickRequest(hash: string): PickFor | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const pages = params.get("pages") ?? "";
  const parsed = placesRequestSchema.safeParse({
    server: params.get("server"),
    workspaceId: params.get("workspace"),
    chatId: params.get("chat"),
    pages: pages === "" ? [] : pages.split(","),
    change: null,
  });
  if (!parsed.success || parsed.data.chatId === null) return null;
  const { server, workspaceId, chatId } = parsed.data;
  return { server, workspaceId, chatId, pages: parsed.data.pages };
}
