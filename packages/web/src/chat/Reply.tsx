import { createMarkdownView } from "@conotes/editor";
import type { MarkdownView } from "@conotes/editor";
import { useLayoutEffect, useRef } from "react";
import type { ReactElement } from "react";
import { openWorkspacePath } from "../workspace/actions";
import { useWorkspace } from "../workspace/WorkspaceContext";

export function Reply({
  text,
  streaming,
}: {
  text: string;
  streaming: boolean;
}): ReactElement {
  const workspace = useWorkspace();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<MarkdownView | null>(null);

  useLayoutEffect(() => {
    if (host.current === null) return;
    const created = createMarkdownView(host.current.ownerDocument, {
      className: "reply",
      openLink: (href) => {
        openWorkspacePath(workspace, href);
      },
    });
    host.current.append(created.element);
    view.current = created;
    return () => {
      view.current = null;
      created.destroy();
    };
  }, [workspace]);

  useLayoutEffect(() => {
    view.current?.show(text, streaming);
  }, [text, streaming]);

  return <div ref={host} className="reply-host" />;
}
