import { canEditAs } from "@conotes/core";
import { useStore } from "../state/store";
import { useWorkspace, useWorkspaceState } from "../workspace/WorkspaceContext";
import type { JobsState } from "./jobs";

export function useJobs<Selected>(
  select: (state: JobsState) => Selected,
): Selected {
  return useStore(useWorkspace().jobs.state, select);
}

export function useMayAddJobs(): boolean {
  const workspace = useWorkspace();
  return useWorkspaceState(
    (state) =>
      canEditAs(state.access.role) &&
      workspace.account?.session.kind !== "guest",
  );
}
