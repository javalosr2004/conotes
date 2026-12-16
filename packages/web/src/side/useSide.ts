import { useStore } from "../state/store";
import { useWorkspace } from "../workspace/WorkspaceContext";
import type { SidePanel } from "./panelState";

export function useSide<Selected>(
  select: (panel: SidePanel) => Selected,
): Selected {
  return useStore(useWorkspace().side, select);
}
