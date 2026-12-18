import { createPreview } from "@conotes/editor";
import type { Preview } from "@conotes/editor";
import { useLayoutEffect, useRef } from "react";
import type { ReactElement } from "react";
import { useAppFrame } from "../../files/useAppFrame";
import { workspaceFileUrl } from "../../files/fileUrl";
import {
  useWorkspace,
  useWorkspaceState,
} from "../../workspace/WorkspaceContext";

export function LiveSvg({ source }: { source: string }): ReactElement {
  const { renderers } = useWorkspace().runtime;
  const host = useRef<HTMLDivElement>(null);
  const preview = useRef<Preview | null>(null);

  useLayoutEffect(() => {
    const renderer = renderers.find("svg");
    if (host.current === null || renderer === null) return;
    const shown = createPreview(host.current.ownerDocument, renderer);
    host.current.append(shown.element);
    preview.current = shown;
    return () => {
      preview.current = null;
      shown.destroy();
      shown.element.remove();
    };
  }, [renderers]);

  useLayoutEffect(() => {
    preview.current?.show(source, { animate: true, streaming: true });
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
  const frame = useAppFrame(url);
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (/\.svg$/i.test(path)) {
    return <img className="artifact-image" src={url} alt={name} />;
  }
  return (
    <iframe
      className="artifact-frame"
      ref={frame}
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
