import { createNativeSvg, repairPartialSvg } from "@conotes/editor";
import { useLayoutEffect, useRef } from "react";
import type { ReactElement } from "react";
import { workspaceFileUrl } from "../../files/fileUrl";
import {
  useWorkspace,
  useWorkspaceState,
} from "../../workspace/WorkspaceContext";

export function LiveSvg({ source }: { source: string }): ReactElement {
  const host = useRef<HTMLDivElement>(null);
  const show = useRef<((svg: string) => void) | null>(null);

  useLayoutEffect(() => {
    if (host.current === null) return;
    const drawing = createNativeSvg(host.current.ownerDocument);
    host.current.append(drawing.element);
    show.current = (svg) => {
      drawing.show(svg, true);
    };
    return () => {
      show.current = null;
      drawing.element.remove();
    };
  }, []);

  useLayoutEffect(() => {
    const repaired = repairPartialSvg(source);
    if (repaired !== null) show.current?.(repaired);
  }, [source]);

  return <div ref={host} className="artifact-live" />;
}

export function ArtifactView({
  path,
  version,
}: {
  path: string;
  version: string;
}): ReactElement {
  const filesRoot = useWorkspace().place.filesRoot;
  const current = useWorkspaceState(
    (state) => state.entries.get(path)?.version,
  );
  const url = workspaceFileUrl(filesRoot, path, current ?? version);
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (/\.svg$/i.test(path)) {
    return <img className="artifact-image" src={url} alt={name} />;
  }
  return (
    <iframe
      className="artifact-frame"
      src={url}
      title={name}
      sandbox="allow-scripts"
      loading="lazy"
    />
  );
}

export function WritingTail({ text }: { text: string }): ReactElement {
  const lines = text.split("\n");
  return <pre className="writing-tail">{lines.slice(-12).join("\n")}</pre>;
}
