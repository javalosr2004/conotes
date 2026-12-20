import { wikiTarget } from "@conotes/core";
import { openWikiLink, wikiEntry } from "../workspace/wikiLinks";
import { createMarkdownView } from "@conotes/editor";
import type { MarkdownView } from "@conotes/editor";
import { useLayoutEffect, useRef } from "react";
import type { ReactElement } from "react";
import { linkedPath, workspaceFileUrl } from "../files/fileUrl";
import { openWorkspacePath } from "../workspace/actions";
import { useWorkspace } from "../workspace/WorkspaceContext";

export function Reply({
  text,
  streaming,
  folder = "",
}: {
  text: string;
  streaming: boolean;
  folder?: string;
}): ReactElement {
  const workspace = useWorkspace();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<MarkdownView | null>(null);

  useLayoutEffect(() => {
    if (host.current === null) return;
    const created = createMarkdownView(host.current.ownerDocument, {
      className: "reply",
      renderers: workspace.runtime.renderers,
      openLink: (href) => {
        const from = folder ? folder + "/" : "";
        if (openWikiLink(workspace, from, href)) return;
        const path = linkedPath(folder, href);
        openWorkspacePath(workspace, path === null ? href : encodeURI(path));
      },
      workspaceFileUrl: (href) => {
        const target = wikiTarget(href);
        const path =
          target === null
            ? linkedPath(folder, href)
            : (wikiEntry(workspace, folder ? folder + "/" : "", target)?.path ??
              null);
        return path === null
          ? null
          : workspaceFileUrl(workspace.place.filesRoot, path);
      },
    });
    host.current.append(created.element);
    view.current = created;
    return () => {
      view.current = null;
      created.destroy();
    };
  }, [workspace, folder]);

  useLayoutEffect(() => {
    view.current?.show(text, streaming);
  }, [text, streaming]);

  return <div ref={host} className="reply-host" />;
}
