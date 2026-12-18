import { useEffect, useRef } from "react";
import type { ReactElement } from "react";

import { linkedFileUrl } from "../files/fileUrl";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { mountEditor } from "./editorBoundary";
import type { DocJson } from "./pageState";

export function DocPreview({
  doc,
  title,
  folder,
}: {
  doc: DocJson;
  title: string;
  folder: string;
}): ReactElement {
  const host = useRef<HTMLDivElement>(null);
  const {
    mountApp,
    place: { filesRoot },
  } = useWorkspace();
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
      mountApp,
      watchFileUrl: (href, show) => {
        show(linkedFileUrl(filesRoot, folder, href));
        return () => undefined;
      },
    });
    return () => {
      preview.destroy();
    };
  }, [doc, title, folder, filesRoot, mountApp]);
  return <div ref={host} className="doc-preview" />;
}
