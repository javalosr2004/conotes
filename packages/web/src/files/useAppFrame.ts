import { embeddedUrl } from "@conotes/editor";
import type { RefCallback } from "react";
import { useCallback } from "react";
import { useWorkspace } from "../workspace/WorkspaceContext";

export function useAppFrame(url: string): RefCallback<HTMLIFrameElement> {
  const { mountApp } = useWorkspace();
  return useCallback(
    (frame: HTMLIFrameElement | null) => {
      if (frame !== null) return mountApp(frame, embeddedUrl(url));
    },
    [mountApp, url],
  );
}
