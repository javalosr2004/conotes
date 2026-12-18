import { followTheme } from "../theme/theme";
import { z } from "zod";
import {
  appDataPath,
  storageOperationSchema,
  storageLimit,
  workspacePathSchema,
} from "@conotes/protocol";
import type { SocketClient } from "../connection/socketClient";

const link = z.strictObject({ href: z.string().min(1).max(8192) });
const hello = z.strictObject({ conotesStorage: z.uuid() });
const request = z.strictObject({
  id: z.int().positive(),
  operation: storageOperationSchema,
});
const offline = "The workspace is disconnected. Try again when it reconnects.";

function connect(
  port: MessagePort,
  client: SocketClient,
  path: string,
  follow: (href: string) => void,
): () => void {
  const pending = new Map<string, number>();
  let dataPath = appDataPath(path);
  const send = (
    id: number,
    operation: z.infer<typeof storageOperationSchema>,
  ) => {
    if (!client.isOpen()) {
      port.postMessage({ id, result: { error: offline } });
      return;
    }
    const token = crypto.randomUUID();
    pending.set(token, id);
    client.send({ type: "storage.request", path, id: token, operation });
  };
  const refresh = () => {
    send(0, { op: "read" });
  };
  port.onmessage = (event: MessageEvent<unknown>) => {
    const address = link.safeParse(event.data);
    if (address.success) {
      follow(address.data.href.trim());
      return;
    }
    const parsed = request.safeParse(event.data);
    if (!parsed.success) {
      const identity = z.object({ id: z.int() }).safeParse(event.data);
      if (identity.success)
        port.postMessage({
          id: identity.data.id,
          result: { error: "Use a string key and a JSON value." },
        });
      return;
    }
    const { id, operation } = parsed.data;
    if (
      ("key" in operation && operation.key.length > 200) ||
      (operation.op === "set" && operation.json.length > storageLimit)
    ) {
      port.postMessage({
        id,
        result: {
          error: "Use a key up to 200 characters and data up to 1 MB.",
        },
      });
      return;
    }
    send(id, operation);
  };
  const messages = client.onMessage((message) => {
    if (message.type === "storage.result") {
      const id = pending.get(message.id);
      if (id === undefined) return;
      pending.delete(message.id);
      if (message.dataPath) dataPath = message.dataPath;
      port.postMessage({ id, result: message.result });
    }
    if (
      message.type === "workspace.joined" ||
      message.type === "myAccess.changed" ||
      (message.type === "tree.changed" &&
        message.changes.some((change) =>
          change.kind === "upserted"
            ? change.entry.path === dataPath
            : change.kind === "removed" && change.path === dataPath,
        ))
    )
      refresh();
  });
  const status = client.status.subscribe(() => {
    if (client.isOpen()) return;
    for (const id of pending.values())
      port.postMessage({ id, result: { error: offline } });
    pending.clear();
  });
  refresh();
  return () => {
    messages();
    status();
    port.close();
  };
}

function appPath(address: string, root: string): string | null {
  if (!address.startsWith(root) || !/\.html?$/i.test(address)) return null;
  try {
    return workspacePathSchema.parse(
      decodeURIComponent(address.slice(root.length)),
    );
  } catch {
    return null;
  }
}

export function mountApp(
  client: SocketClient,
  root: string,
  frame: HTMLIFrameElement,
  url: string,
  open: (path: string, href: string) => void,
): () => void {
  const address = url.split(/[?#]/)[0] ?? "";
  const path = appPath(address, root);
  if (path === null) {
    frame.src = url;
    return () => undefined;
  }
  const stopTheme = followTheme(frame);
  const nonce = crypto.randomUUID();
  const host = frame.ownerDocument.defaultView;
  let stop: (() => void) | undefined;
  const receive = (event: MessageEvent<unknown>) => {
    if (!event.source || event.source !== frame.contentWindow) return;
    const parsed = hello.safeParse(event.data);
    const port = event.ports[0];
    if (!parsed.success || parsed.data.conotesStorage !== nonce || !port)
      return;
    stop?.();
    stop = connect(port, client, path, (href) => {
      if (host?.navigator.userActivation.isActive && frame.isConnected)
        open(path, href);
    });
  };
  host?.addEventListener("message", receive);
  frame.src = url + "&bridge=" + nonce;
  return () => {
    stopTheme();
    host?.removeEventListener("message", receive);
    stop?.();
  };
}
