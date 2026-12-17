import type { FileLinks } from "../nodeViews";

export interface RemoteImages {
  allowed(host: string): boolean;
  allow(host: string): void;
  frameUrl(src: string): string;
}

export const noRemoteImages: RemoteImages = {
  allowed: () => false,
  allow: () => undefined,
  frameUrl: () => "about:blank",
};

const allowEvent = "conotes-remote-host";

export function remoteHost(src: string): string | null {
  if (!/^https?:\/\//i.test(src)) return null;
  try {
    return new URL(src).host;
  } catch {
    return null;
  }
}

function sizeOf(data: unknown): [number, number] | null {
  if (typeof data !== "object" || data === null) return null;
  const size: unknown = Reflect.get(data, "conotesImage");
  if (!Array.isArray(size)) return null;
  const width: unknown = size[0];
  const height: unknown = size[1];
  return typeof width === "number" && typeof height === "number" && width > 0
    ? [width, height]
    : null;
}

function action(doc: Document, label: string, run: () => void): HTMLElement {
  const button = doc.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.addEventListener("click", (event) => {
    event.preventDefault();
    run();
  });
  return button;
}

export function remoteImageView(
  frame: HTMLElement,
  src: string,
  host: string,
  alt: string,
  links: FileLinks,
  root: HTMLElement,
): () => void {
  const doc = frame.ownerDocument;
  const window = doc.defaultView;
  frame.classList.add("is-remote");
  let stop = (): void => undefined;
  const load = (): void => {
    stop();
    frame.dataset.state = "loading";
    const embed = doc.createElement("iframe");
    embed.className = "remote-image-frame";
    embed.title = alt === "" ? `Image from ${host}` : alt;
    embed.setAttribute("sandbox", "allow-scripts");
    embed.setAttribute("referrerpolicy", "no-referrer");
    embed.src = links.remoteImages.frameUrl(src);
    const onMessage = (event: MessageEvent): void => {
      if (event.source !== embed.contentWindow) return;
      const size = sizeOf(event.data);
      frame.dataset.state = size === null ? "failed" : "ready";
      if (size !== null) {
        embed.style.width = `${String(size[0])}px`;
        embed.style.aspectRatio = `${String(size[0])} / ${String(size[1])}`;
      }
    };
    window?.addEventListener("message", onMessage);
    stop = () => window?.removeEventListener("message", onMessage);
    frame.replaceChildren(embed);
  };
  const onAllowed = (event: Event): void => {
    if (Reflect.get(event, "detail") === host) load();
  };
  if (links.remoteImages.allowed(host)) {
    load();
  } else {
    frame.dataset.state = "ask";
    const ask = doc.createElement("span");
    ask.className = "remote-image-ask";
    const label = doc.createElement("span");
    label.textContent = `Image from ${host}`;
    if (alt !== "") label.title = alt;
    ask.append(
      label,
      action(doc, "Load", load),
      action(doc, `Always load from ${host}`, () => {
        links.remoteImages.allow(host);
        const Custom = window?.CustomEvent ?? CustomEvent;
        root.dispatchEvent(new Custom(allowEvent, { detail: host }));
      }),
    );
    frame.replaceChildren(ask);
    root.addEventListener(allowEvent, onAllowed);
  }
  return () => {
    stop();
    root.removeEventListener(allowEvent, onAllowed);
  };
}
