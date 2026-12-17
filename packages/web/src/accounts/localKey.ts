import { localKeyAnswerSchema } from "@conotes/protocol";

const storedKey = "conotes:local-key";

export function localKey(): string | null {
  try {
    return window.localStorage.getItem(storedKey);
  } catch {
    return null;
  }
}

export function forgetLocalKey(): void {
  try {
    window.localStorage.removeItem(storedKey);
  } catch {
    return;
  }
}

export async function claimOpenCode(): Promise<void> {
  const code = /^#open=([\w-]+)$/.exec(window.location.hash)?.[1];
  if (code === undefined) return;
  window.history.replaceState(
    null,
    "",
    window.location.pathname + window.location.search,
  );
  const answer = await fetch("/api/local/key", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  }).catch(() => null);
  const parsed = localKeyAnswerSchema.safeParse(
    await answer?.json().catch(() => null),
  );
  if (!parsed.success) return;
  try {
    window.localStorage.setItem(storedKey, parsed.data.key);
  } catch {
    return;
  }
}
