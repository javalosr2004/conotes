import type { ReactElement } from "react";
import { Logo } from "../brand/Logo";
import { WorkingDots } from "../ui/WorkingDots";

export function Starting(): ReactElement {
  return (
    <div className="starting" role="status" aria-label="Connecting">
      <Logo size={40} />
      <WorkingDots />
    </div>
  );
}
