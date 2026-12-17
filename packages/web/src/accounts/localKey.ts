import {
  localCodeRefusalSchema,
  localKeyAnswerSchema,
} from "@conotes/protocol";

const storedKey = "conotes:local-key";
const storedRefusal = "conotes:open-refused";

export const notOpenedHere =
  "This browser has not opened CoNotes on this computer yet.";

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
  const body: unknown = await answer?.json().catch(() => null);
  const claimed = localKeyAnswerSchema.safeParse(body);
  const refused = localCodeRefusalSchema.safeParse(body);
  try {
    if (claimed.success) {
      window.localStorage.setItem(storedKey, claimed.data.key);
      window.sessionStorage.removeItem(storedRefusal);
    } else if (refused.success && localKey() === null) {
      window.sessionStorage.setItem(storedRefusal, refused.data.refused);
    }
  } catch {
    return;
  }
}

export function lockedReason(): string {
  try {
    return window.sessionStorage.getItem(storedRefusal) ?? notOpenedHere;
  } catch {
    return notOpenedHere;
  }
}
