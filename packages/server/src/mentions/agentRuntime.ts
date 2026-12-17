import type { RuntimeSummary } from "@conotes/protocol";

export function agentRuntimeFor(
  runtimes: readonly RuntimeSummary[],
  userId: string,
  agent: string,
  preferred: string | null,
): string | null {
  const rank = (runtime: RuntimeSummary): number =>
    (runtime.id === preferred ? 0 : 4) +
    (runtime.owner === userId ? 0 : 2) +
    (runtime.online ? 0 : 1);
  const found = runtimes
    .filter((runtime) =>
      runtime.agents.some(
        (item) => item.id === agent && item.state === "ready",
      ),
    )
    .toSorted((a, b) => rank(a) - rank(b))[0];
  return found?.id ?? null;
}
