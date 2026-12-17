import type { RemoteImages } from "@conotes/editor";

function storedHosts(key: string): Set<string> {
  try {
    const stored: unknown = JSON.parse(
      window.localStorage.getItem(key) ?? "[]",
    );
    return new Set(
      Array.isArray(stored)
        ? stored.filter((host) => typeof host === "string")
        : [],
    );
  } catch {
    return new Set();
  }
}

export function remoteImagesFor(workspaceId: string): RemoteImages {
  const key = `conotes:remote-image-hosts:${workspaceId}`;
  return {
    allowed: (host) => storedHosts(key).has(host),
    allow: (host) => {
      const hosts = storedHosts(key).add(host);
      try {
        window.localStorage.setItem(key, JSON.stringify([...hosts]));
      } catch {
        return;
      }
    },
    frameUrl: (src) => `/remote-image#${encodeURIComponent(src)}`,
  };
}
