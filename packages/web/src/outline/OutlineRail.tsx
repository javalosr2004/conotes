import "./outline.css";
import type { ReactElement } from "react";
import { usePageEditor } from "../page/PageEditorContext";
import { useActiveHeading, useOutline } from "./useActiveHeading";

export function OutlineRail(): ReactElement | null {
  const outline = useOutline();
  const active = useActiveHeading(outline);
  const { editor } = usePageEditor();
  if (outline.length < 2) return null;
  return (
    <nav className="outline-rail" aria-label="Outline">
      <div className="outline-ticks" aria-hidden="true">
        {outline.map((heading, index) => (
          <span
            key={heading.id}
            className="outline-tick"
            data-level={heading.level}
            data-active={index === active}
          />
        ))}
      </div>
      <ol className="outline-card">
        {outline.map((heading, index) => (
          <li key={heading.id}>
            <button
              type="button"
              className="outline-link"
              data-level={heading.level}
              aria-current={index === active ? "location" : undefined}
              onClick={() => {
                editor.scrollToBlock(heading.id);
              }}
            >
              {heading.text || "Untitled heading"}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
