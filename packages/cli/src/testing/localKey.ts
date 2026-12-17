import { localKeyAnswerSchema } from "@conotes/protocol";

export async function localKeyFrom(link: string): Promise<string> {
  const { origin, hash } = new URL(link);
  const answer = await fetch(`${origin}/api/local/key`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ code: hash.slice("#open=".length) }),
  });
  return localKeyAnswerSchema.parse(await answer.json()).key;
}
