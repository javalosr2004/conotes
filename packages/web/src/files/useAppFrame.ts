import { embeddedUrl } from "@conotes/editor";
import type { RefCallback } from "react";
import { useCallback } from "react";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { mountApp } from "./appStorage";

export function useAppFrame(url: string): RefCallback<HTMLIFrameElement> {
  const { client, place } = useWorkspace();
  return useCallback(
    (frame: HTMLIFrameElement | null) => {
      if (frame !== null)
        return mountApp(client, place.filesRoot, frame, embeddedUrl(url));
    },
    [client, place.filesRoot, url],
  );
}
