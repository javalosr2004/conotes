import { localKeyAnswerSchema } from "@conotes/protocol";

const heldKey = "conotes:local-key";

export function localKey(): string | null {
  return window.sessionStorage.getItem(heldKey);
}

export async function claimLocalKey(): Promise<void> {
  const answer = await fetch("/api/local/key", { method: "POST" });
  const claimed = localKeyAnswerSchema.safeParse(await answer.json());
  if (claimed.success) window.sessionStorage.setItem(heldKey, claimed.data.key);
  else window.sessionStorage.removeItem(heldKey);
}
