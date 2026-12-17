import { useStore } from "../state/store";
import { useWorkspace } from "../workspace/WorkspaceContext";
import type { JobsState } from "./jobs";

export function useJobs<Selected>(
  select: (state: JobsState) => Selected,
): Selected {
  return useStore(useWorkspace().jobs.state, select);
}
