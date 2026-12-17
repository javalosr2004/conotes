import type { ReactElement } from "react";

export function ItemText({
  label,
  detail,
}: {
  label: string;
  detail: string | undefined;
}): ReactElement {
  return detail === undefined ? (
    <span className="menu-label">{label}</span>
  ) : (
    <span className="menu-label menu-two-lines">
      <span className="menu-line">{label}</span>
      <span className="menu-detail">{detail}</span>
    </span>
  );
}
