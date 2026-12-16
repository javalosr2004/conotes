import { useEffect, useRef } from "react";
import type { ReactElement } from "react";
import { linkedFileUrl } from "../files/fileUrl";
import type { DocJson } from "./pageState";
import { mountPlaceholderEditor } from "./placeholder/placeholderEditor";

export function DocPreview({
  doc,
  folder,
}: {
  doc: DocJson;
  folder: string;
}): ReactElement {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    const preview = mountPlaceholderEditor(element, {
      doc,
      editable: false,
      label: "Preview",
      fileUrl: (src) => linkedFileUrl(folder, src),
      events: null,
    });
    return () => {
      preview.destroy();
    };
  }, [doc, folder]);
  return <div ref={host} className="doc-preview" />;
}
