import { localKeyAnswerSchema } from "@conotes/protocol";

export async function claimLocalKey(link: string): Promise<string> {
  const url = new URL(link);
  const response = await fetch(`${url.origin}/api/local/key`, {
    method: "POST",
    headers: { Origin: url.origin, "Content-Type": "application/json" },
    body: JSON.stringify({ code: url.hash.replace(/^#open=/, "") }),
  });
  return localKeyAnswerSchema.parse(await response.json()).key;
}
