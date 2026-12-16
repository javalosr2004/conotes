import type { ReactElement } from "react";

const paths = {
  sidebar:
    "M3.5 2.75h9a1.75 1.75 0 0 1 1.75 1.75v7a1.75 1.75 0 0 1-1.75 1.75h-9A1.75 1.75 0 0 1 1.75 11.5v-7A1.75 1.75 0 0 1 3.5 2.75ZM6 3v10",
  close: "M4.5 4.5l7 7M11.5 4.5l-7 7",
  page: "M4.25 1.75h5l2.5 2.5v9.25a.75.75 0 0 1-.75.75h-6.75a.75.75 0 0 1-.75-.75V2.5a.75.75 0 0 1 .75-.75ZM6 7.75h4M6 10.25h4",
  artifact:
    "M8 1.75l1.4 3.6 3.85.25-2.95 2.5.95 3.75L8 9.8l-3.25 2.05.95-3.75L2.75 5.6l3.85-.25Z",
  file: "M4.25 1.75h5l2.5 2.5v9.25a.75.75 0 0 1-.75.75h-6.75a.75.75 0 0 1-.75-.75V2.5a.75.75 0 0 1 .75-.75ZM9 1.75v2.75h2.75",
  chevron: "M6 4l4 4-4 4",
  down: "M4.5 6.25 8 9.75l3.5-3.5",
  plus: "M8 3v10M3 8h10",
  more: "M3.5 8h.01M8 8h.01M12.5 8h.01",
  star: "M8 2.25l1.75 3.6 3.95.5-2.9 2.75.75 3.9L8 11.1 4.45 13l.75-3.9-2.9-2.75 3.95-.5Z",
  trash:
    "M2.75 4.25h10.5M6.25 4V2.75h3.5V4M4.25 4.25l.6 8.6a1 1 0 0 0 1 .9h4.3a1 1 0 0 0 1-.9l.6-8.6",
  search: "M7 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10ZM10.75 10.75l3 3",
  history: "M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.25 2.5v2.75H5M8 5v3.25l2 1.25",
  undo: "M5.5 3.75 2.75 6.5 5.5 9.25M3 6.5h6.25a3.75 3.75 0 0 1 0 7.5H7",
  redo: "M10.5 3.75l2.75 2.75-2.75 2.75M13 6.5H6.75a3.75 3.75 0 0 0 0 7.5H9",
  bold: "M4.5 2.75h4a2.6 2.6 0 0 1 0 5.25h-4ZM4.5 8h4.75a2.6 2.6 0 0 1 0 5.25H4.5Z",
  italic: "M6.5 2.75h5M4.5 13.25h5M9.75 2.75l-3.5 10.5",
  strike:
    "M2.75 8h10.5M11 4.5A3 2.25 0 0 0 8 2.75c-1.9 0-3.25.9-3.25 2.25M5 11.5a3 2.25 0 0 0 3 1.75c1.9 0 3.25-.9 3.25-2.25",
  code: "M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5",
  text: "M3 3.5h10M8 3.5v9.5",
  bullets: "M6 4h7.25M6 8h7.25M6 12h7.25M2.75 4h.01M2.75 8h.01M2.75 12h.01",
  numbers:
    "M6.5 4h6.75M6.5 8h6.75M6.5 12h6.75M2.5 3l1-.5V6M2.5 9.5c.4-.5 1.9-.6 1.9.4 0 .7-1.9 1.4-1.9 2.6h2",
  tasks: "M2.25 3.25h3v3h-3ZM2.75 11l1 1 2-2.25M8 4.75h5.25M8 11h5.25",
  quote: "M3.5 3v10M6.75 5h6.5M6.75 8h6.5M6.75 11h4",
  divider: "M2 8h12M5 4.5h6M5 11.5h6",
  check: "M3.25 8.5l3 3 6.5-7",
  heading: "M3.25 3v10M9.75 3v10M3.25 8h6.5M12.25 7.5l1.25-.75V13",
  restore: "M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.25 2.5v2.75H5",
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name }: { name: IconName }): ReactElement {
  return (
    <svg
      className="icon"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
