import "./outline.css";
import type { ReactElement } from "react";
import {
  useActiveHeading,
  useOutline,
  useRevealHeading,
} from "./useActiveHeading";

export function OutlineRail(): ReactElement | null {
  const outline = useOutline();
  const active = useActiveHeading(outline.length);
  const reveal = useRevealHeading();
  if (outline.length < 2) return null;
  return (
    <nav className="outline-rail" aria-label="Outline">
      <div className="outline-ticks" aria-hidden="true">
        {outline.map((heading, index) => (
          <span
            key={index}
            className="outline-tick"
            data-level={heading.level}
            data-active={index === active}
          />
        ))}
      </div>
      <ol className="outline-card">
        {outline.map((heading, index) => (
          <li key={index}>
            <button
              type="button"
              className="outline-link"
              data-level={heading.level}
              aria-current={index === active ? "location" : undefined}
              onClick={() => {
                reveal(index);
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
