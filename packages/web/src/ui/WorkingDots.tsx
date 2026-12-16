import "./workingDots.css";
import type { ReactElement } from "react";

export function WorkingDots(): ReactElement {
  return (
    <span className="working-dots" aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}
