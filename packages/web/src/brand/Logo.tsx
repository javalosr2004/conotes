import "./logo.css";
import type { ReactElement } from "react";

export function Logo({ size }: { size: number }): ReactElement {
  return (
    <svg
      className="logo"
      viewBox="66 66 380 380"
      width={size}
      height={size}
      aria-hidden="true"
    >
      <g className="person">
        <path className="caret" d="M84 96h56M84 416h56M112 96v320" />
        <rect className="line" x="148" y="122" width="96" height="28" rx="14" />
        <rect className="line" x="178" y="182" width="96" height="28" rx="14" />
        <rect className="line" x="208" y="242" width="42" height="28" rx="14" />
      </g>
      <g className="agent">
        <path className="caret" d="M372 96h56M372 416h56M400 96v320" />
        <rect className="line" x="268" y="362" width="96" height="28" rx="14" />
        <rect className="line" x="238" y="302" width="96" height="28" rx="14" />
        <rect className="line" x="262" y="242" width="42" height="28" rx="14" />
      </g>
    </svg>
  );
}
