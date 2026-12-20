import { useEffect, useRef } from "react";
import type { ReactElement } from "react";
import { wikiTarget } from "@conotes/core";
import { folderOf } from "../workspace/pageTree";
import { wikiEntry } from "../workspace/wikiLinks";
import { linkedFileUrl, workspaceFileUrl } from "../files/fileUrl";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { mountEditor } from "./editorBoundary";
import type { DocJson } from "./pageState";

export function DocPreview({
  doc,
  title,
  path,
}: {
  doc: DocJson;
  title: string;
  path: string;
}): ReactElement {
  const host = useRef<HTMLDivElement>(null);
  const workspace = useWorkspace();
  const filesRoot = workspace.place.filesRoot;
  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    const preview = mountEditor(element, {
      doc,
      version: 0,
      clientId: "preview",
      title,
      readOnly: true,
      onSteps: () => undefined,
      mountApp: workspace.mountApp,
      watchFileUrl: (href, show) => {
        const target = wikiTarget(href);
        if (target === null)
          show(linkedFileUrl(filesRoot, folderOf(path), href));
        else {
          const entry = wikiEntry(workspace, path, target);
          show(entry ? workspaceFileUrl(filesRoot, entry.path) : "");
        }
        return () => undefined;
      },
    });
    return () => {
      preview.destroy();
    };
  }, [doc, title, path, filesRoot, workspace]);
  return <div ref={host} className="doc-preview" />;
}
